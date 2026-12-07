use axum::{
    body::{to_bytes, Body},
    extract::{Path, State},
    http::{header, Method, Request, Response, StatusCode},
    response::IntoResponse,
};

use crate::cancellation_fees::CancellationFeeConfig;

const MAX_PROXY_BODY_BYTES: usize = 5 * 1024 * 1024;

/// Narrow BFF used by the Vite/Tauri client. The browser-facing extension
/// proxy authenticates the caller first; this handler then forwards only the
/// Field endpoints needed by Course Board and never exposes an arbitrary URL.
pub async fn proxy_field_api(
    State(state): State<crate::AppState>,
    State(client): State<reqwest::Client>,
    State(config): State<CancellationFeeConfig>,
    Path(path): Path<String>,
    request: Request<Body>,
) -> Response<Body> {
    let normalized_path = format!("/{}", path.trim_start_matches('/'));
    if !is_allowed_route(request.method(), &normalized_path) {
        return proxy_error(StatusCode::NOT_FOUND, "Field API path is not available");
    }

    let Some(base_url) = config.field_api_url.as_deref() else {
        return proxy_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "TACHYON_FIELD_API_URL is not configured",
        );
    };
    if base_url
        .trim()
        .eq_ignore_ascii_case(crate::config::EMPTY_COURSE_STORE_URL)
        || base_url.trim().starts_with("empty://")
    {
        return proxy_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "TACHYON_FIELD_API_URL is not configured (empty course store is active)",
        );
    }
    let Ok(mut url) = reqwest::Url::parse(base_url) else {
        return proxy_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "TACHYON_FIELD_API_URL is invalid",
        );
    };
    url.set_path(&normalized_path);
    url.set_query(request.uri().query());

    let (parts, body) = request.into_parts();
    let method = match reqwest::Method::from_bytes(parts.method.as_str().as_bytes()) {
        Ok(method) => method,
        Err(_) => return proxy_error(StatusCode::METHOD_NOT_ALLOWED, "Unsupported method"),
    };
    let body = match to_bytes(body, MAX_PROXY_BODY_BYTES).await {
        Ok(body) => body,
        Err(_) => return proxy_error(StatusCode::PAYLOAD_TOO_LARGE, "Request body is too large"),
    };

    let requested_method = method.clone();
    let operator_id = parts
        .headers
        .get("x-operator-id")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    let mut outbound = client.request(method, url);
    // User-origin invoice and dedicated cancellation-fee actions authorize the
    // signed-in caller upstream, even when other Field integrations use an
    // optional service-account override.
    let authorization = outbound_authorization(
        &normalized_path,
        config.field_upstream_authorization.as_deref(),
        &parts.headers,
    );
    if (is_bridge_export_path(&normalized_path)
        || is_cancellation_fee_path(&normalized_path)
        || is_invoice_path(&normalized_path)
        || is_field_client_context_path(&normalized_path)
        || is_field_agent_path(&normalized_path))
        && authorization.is_none()
    {
        return proxy_error(
            StatusCode::UNAUTHORIZED,
            "Bearer authentication is required",
        );
    }
    if let Some(authorization) = authorization {
        outbound = outbound.header(header::AUTHORIZATION.as_str(), authorization);
    }
    for name in [header::CONTENT_TYPE, header::ACCEPT, header::IF_MATCH] {
        if let Some(value) = parts.headers.get(&name) {
            outbound = outbound.header(name.as_str(), value.as_bytes());
        }
    }
    for name in ["x-operator-id", "x-platform-id", "idempotency-key"] {
        if let Some(value) = parts.headers.get(name) {
            outbound = outbound.header(name, value.as_bytes());
        }
    }
    if is_field_agent_path(&normalized_path) {
        for name in ["x-field-agent-app", "x-field-agent-capabilities", "origin"] {
            if let Some(value) = parts.headers.get(name) {
                outbound = outbound.header(name, value.as_bytes());
            }
        }
    }
    if !body.is_empty() {
        outbound = outbound.body(body);
    }

    let upstream = match outbound.send().await {
        Ok(response) => response,
        Err(error) => {
            tracing::warn!(%error, %normalized_path, "Field API proxy request failed");
            return proxy_error(StatusCode::BAD_GATEWAY, "Field API request failed");
        }
    };
    let upstream_status = upstream.status();
    // Field has rejected the forwarded authentication, not the action. Keep it
    // separate from a real 403 policy denial so the UI can enter the re-login
    // flow without logging out an operator who merely lacks one permission.
    if upstream_status == reqwest::StatusCode::UNAUTHORIZED {
        tracing::warn!(
            %normalized_path,
            "Field API rejected the forwarded authentication"
        );
        return proxy_authentication_expired("Field authentication expired; sign in again");
    }
    // A member's permissions just changed upstream. Remembered allowances for
    // this tenant describe the old answer, so drop them rather than let an
    // operator watch a revocation appear to do nothing for a minute.
    if upstream_status.is_success() && changes_permissions(&requested_method, &normalized_path) {
        if let Some(operator_id) = operator_id.as_deref() {
            state.forget_tenant_allowances(operator_id);
        }
    }
    let status = StatusCode::from_u16(upstream_status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let content_type = upstream.headers().get(header::CONTENT_TYPE).cloned();
    let content_disposition = upstream.headers().get(header::CONTENT_DISPOSITION).cloned();
    let response_body = match upstream.bytes().await {
        Ok(bytes) => bytes,
        Err(error) => {
            tracing::warn!(%error, %normalized_path, "Field API proxy response failed");
            return proxy_error(StatusCode::BAD_GATEWAY, "Field API response failed");
        }
    };

    let mut response = Response::builder().status(status);
    if let Some(value) = content_type {
        response = response.header(header::CONTENT_TYPE, value);
    }
    if let Some(value) = content_disposition {
        response = response.header(header::CONTENT_DISPOSITION, value);
    }
    response
        .body(Body::from(response_body))
        .unwrap_or_else(|_| proxy_error(StatusCode::BAD_GATEWAY, "Field API response was invalid"))
}

/// User-origin invoice and bridge actions use the same caller bearer the
/// authentication middleware verified. Other integrations retain their
/// optional static override.
fn outbound_authorization<'a>(
    path: &str,
    upstream_override: Option<&'a str>,
    inbound_headers: &'a axum::http::HeaderMap,
) -> Option<&'a str> {
    // Dedicated cancellation-fee actions are user operations. Preserve the
    // bearer that CourseBoard's auth layer verified instead of replacing it
    // with a broad Field service token from configuration.
    if is_bridge_export_path(path)
        || is_cancellation_fee_path(path)
        || is_invoice_path(path)
        || is_field_client_context_path(path)
        || is_field_agent_path(path)
        || path == STOREFRONT_PROFILE_PATH
    {
        return crate::course::interfaces::http::caller_bearer(inbound_headers).ok();
    }
    if let Some(value) = upstream_override.filter(|value| !value.trim().is_empty()) {
        return Some(value);
    }
    inbound_headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .filter(|value| value.starts_with("Bearer ") && !value["Bearer ".len()..].trim().is_empty())
}

fn proxy_error(status: StatusCode, message: &'static str) -> Response<Body> {
    (
        status,
        [(header::CONTENT_TYPE, "application/json")],
        format!(r#"{{"message":"{message}"}}"#),
    )
        .into_response()
}

fn proxy_authentication_expired(message: &'static str) -> Response<Body> {
    (
        StatusCode::UNAUTHORIZED,
        [(header::CONTENT_TYPE, "application/json")],
        format!(r#"{{"error":"upstream_authentication_expired","message":"{message}"}}"#),
    )
        .into_response()
}

fn is_allowed_path(path: &str) -> bool {
    if !has_safe_segments(path) {
        return false;
    }

    // No extension path is proxied: the UI reaches extension status and config
    // through CourseBoard's own routes only, and CourseBoard is not a Field
    // extension (ADR-0010).
    path == "/v1/erp/reservation-products"
        || path == "/v1/order/products"
        || path == "/v1/erp/staff"
        || is_non_empty_subpath(path, "/v1/erp/staff")
        || path == "/v1/erp/reservation-types"
        || is_field_iam_path(path)
        || is_reservation_billing_invoice_path(path)
        || is_order_detail_path(path)
        || is_field_client_context_path(path)
        || is_field_agent_path(path)
        || is_cancellation_fee_path(path)
        || is_invoice_path(path)
        || is_bridge_export_path(path)
        || path == STOREFRONT_PROFILE_PATH
}

const STOREFRONT_PROFILE_PATH: &str = "/v1/field/storefront-profile";

pub(crate) fn is_allowed_route(method: &Method, path: &str) -> bool {
    if matches!(path, "/v1/order/products" | "/v1/erp/reservation-products") {
        return method == Method::GET;
    }
    if is_field_agent_path(path) {
        return method == Method::POST;
    }
    if !is_allowed_path(path) {
        return false;
    }

    if is_bridge_export_path(path) {
        return (method == Method::GET && !path.ends_with("/render"))
            || (method == Method::POST
                && (path == "/v1/bridge/exports/definitions" || path.ends_with("/render")));
    }

    if path == "/v1/erp/reservation-types" {
        return method == Method::GET;
    }
    if path == "/v1/erp/staff" {
        return method == Method::GET || method == Method::POST;
    }
    // Roster edits and removals use Field HRM's member update and delete. Keep
    // this narrower than the general `/staff/*` prefix: these may reach one
    // member only, not clock, leave, payroll, or any future nested HRM
    // operation. DELETE hides the member upstream and keeps their attendance
    // and payroll, but Field offers no way back — the roster screen confirms
    // before it is called.
    if is_staff_member_path(path) {
        return method == Method::PATCH || method == Method::DELETE;
    }
    // Tenant member management via the Field IAM surface (gated upstream by
    // the ERP action `field:ManageUsers`). Raw /v1/auth/* stays blocked — the
    // Field host does not serve it.
    if path == "/v1/field/iam/users" {
        return method == Method::GET;
    }
    if path == "/v1/field/iam/users/invite" {
        return method == Method::POST;
    }
    if is_field_iam_user_policies_path(path) {
        return method == Method::PUT;
    }
    if is_field_iam_user_path(path) {
        return method == Method::DELETE;
    }
    if is_non_empty_subpath(path, "/v1/erp/staff") {
        return method == Method::POST;
    }
    if is_reservation_billing_invoice_path(path) {
        return method == Method::POST;
    }
    if is_order_detail_path(path) {
        return method == Method::GET;
    }
    if is_field_client_context_path(path) {
        return method == Method::GET;
    }
    // The cancellation-fee payment page shows the facility logo Field keeps on
    // the storefront profile; the logo screen reads it and saves it back.
    // Field gates both with its own reservation actions.
    if path == STOREFRONT_PROFILE_PATH {
        return method == Method::GET || method == Method::PUT;
    }
    if is_cancellation_fee_path(path) {
        if path == "/v1/cancellation-fees" {
            return method == Method::GET || method == Method::POST;
        }
        let Some(suffix) = path.strip_prefix("/v1/cancellation-fees/") else {
            return false;
        };
        let mut segments = suffix.split('/');
        return match (segments.next(), segments.next(), segments.next()) {
            (Some(_invoice_id), None, None) => method == Method::GET || method == Method::PATCH,
            (Some(_invoice_id), Some("fulfill" | "send"), None) => method == Method::POST,
            _ => false,
        };
    }
    if path == "/v1/invoices" {
        return method == Method::GET || method == Method::POST;
    }

    let Some(suffix) = path.strip_prefix("/v1/invoices/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    match (segments.next(), segments.next(), segments.next()) {
        (Some(_invoice_id), None, None) => method == Method::GET || method == Method::PATCH,
        (Some(_invoice_id), Some("fulfill"), None) => method == Method::POST,
        _ => false,
    }
}

fn has_safe_segments(path: &str) -> bool {
    path.starts_with('/')
        && !path.contains('\\')
        && path
            .split('/')
            .skip(1)
            .all(|segment| !segment.is_empty() && segment != "." && segment != "..")
}

/// Only the shared export catalogue, definition list/create, and CSV download.
/// Field checks the user's Bridge permission and the source's read permission.
fn is_bridge_export_path(path: &str) -> bool {
    if path == "/v1/bridge/exports/objects" || path == "/v1/bridge/exports/definitions" {
        return true;
    }
    let Some(suffix) = path.strip_prefix("/v1/bridge/exports/definitions/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next(), segments.next()),
        (Some(definition_id), Some("csv" | "render"), None) if !definition_id.is_empty()
    )
}

fn is_non_empty_subpath(path: &str, prefix: &str) -> bool {
    path.strip_prefix(prefix)
        .and_then(|suffix| suffix.strip_prefix('/'))
        .is_some_and(|suffix| !suffix.is_empty())
}

/// Exactly `/v1/erp/staff/{staff_id}`, with no nested operation after the id.
fn is_staff_member_path(path: &str) -> bool {
    let Some(suffix) = path.strip_prefix("/v1/erp/staff/") else {
        return false;
    };
    !suffix.is_empty() && !suffix.contains('/')
}

/// Whether a proxied call changes who may do what in the tenant.
///
/// The IAM writes this app offers: replacing a member's policies, inviting one,
/// and removing one. A read never invalidates anything.
fn changes_permissions(method: &reqwest::Method, path: &str) -> bool {
    match *method {
        reqwest::Method::PUT => is_field_iam_user_policies_path(path),
        reqwest::Method::POST => path == "/v1/field/iam/users/invite",
        reqwest::Method::DELETE => is_field_iam_user_path(path),
        _ => false,
    }
}

fn is_field_iam_path(path: &str) -> bool {
    path == "/v1/field/iam/users"
        || path == "/v1/field/iam/users/invite"
        || is_field_iam_user_policies_path(path)
        || is_field_iam_user_path(path)
}

/// `/v1/field/iam/users/{user_id}` (excluding the static `invite` segment).
fn is_field_iam_user_path(path: &str) -> bool {
    let Some(suffix) = path.strip_prefix("/v1/field/iam/users/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next()),
        (Some(user_id), None) if !user_id.is_empty() && user_id != "invite"
    )
}

/// `/v1/field/iam/users/{user_id}/policies`
fn is_field_iam_user_policies_path(path: &str) -> bool {
    let Some(suffix) = path.strip_prefix("/v1/field/iam/users/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next(), segments.next()),
        (Some(user_id), Some("policies"), None) if !user_id.is_empty() && user_id != "invite"
    )
}

fn is_reservation_billing_invoice_path(path: &str) -> bool {
    let Some(suffix) = path.strip_prefix("/v1/erp/reservations/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next(), segments.next()),
        (Some(reservation_id), Some("billing-invoice"), None) if !reservation_id.is_empty()
    )
}

fn is_order_detail_path(path: &str) -> bool {
    let Some(suffix) = path.strip_prefix("/v1/erp/orders/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next()),
        (Some(order_id), None) if !order_id.is_empty()
    )
}

fn is_invoice_path(path: &str) -> bool {
    if path == "/v1/invoices" {
        return true;
    }
    let Some(suffix) = path.strip_prefix("/v1/invoices/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    match (segments.next(), segments.next(), segments.next()) {
        (Some(invoice_id), None, None) => !invoice_id.is_empty(),
        (Some(invoice_id), Some("fulfill"), None) => !invoice_id.is_empty(),
        _ => false,
    }
}

/// Dedicated cancellation-fee API surface. Generic invoice paths remain
/// available to other CourseBoard screens, but the cancellation-fee UI has no
/// route back to them.
fn is_cancellation_fee_path(path: &str) -> bool {
    if path == "/v1/cancellation-fees" {
        return true;
    }
    let Some(suffix) = path.strip_prefix("/v1/cancellation-fees/") else {
        return false;
    };
    let mut segments = suffix.split('/');
    matches!(
        (segments.next(), segments.next(), segments.next()),
        (Some(invoice_id), None, None)
            | (Some(invoice_id), Some("fulfill" | "send"), None)
            if !invoice_id.is_empty()
    )
}

fn is_field_agent_path(path: &str) -> bool {
    if path == "/v1/field/agent/sessions" {
        return true;
    }
    let Some(suffix) = path.strip_prefix("/v1/field/agent/sessions/") else {
        return false;
    };
    let parts: Vec<_> = suffix.split('/').collect();
    matches!(parts.as_slice(), [id, "tool-result" | "tool-call"]
        if id.starts_with("as_") && id.len() <= 128 && id.bytes().all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c)))
}

fn is_field_client_context_path(path: &str) -> bool {
    path == "/v1/field/client-context"
}

#[cfg(test)]
mod tests {
    use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
    use http_body_util::BodyExt;

    use super::{
        is_allowed_path, is_allowed_route, outbound_authorization, proxy_authentication_expired,
    };

    #[tokio::test]
    async fn field_authentication_expiry_has_a_distinct_401_contract() {
        let response = proxy_authentication_expired("Field authentication expired; sign in again");

        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        let body = response
            .into_body()
            .collect()
            .await
            .expect("collect authentication expiry body")
            .to_bytes();
        let body: serde_json::Value =
            serde_json::from_slice(&body).expect("decode authentication expiry body");
        assert_eq!(body["error"], "upstream_authentication_expired");
    }

    #[test]
    fn allows_only_courseboard_field_surfaces() {
        // The extension surface is gone entirely: no CourseBoard screen calls
        // Field's extension paths (ADR-0010), so the proxy refuses them.
        assert!(!is_allowed_path("/v1/erp/extensions/golf-course/courses"));
        assert!(!is_allowed_path("/v1/erp/extensions/status"));
        assert!(!is_allowed_path("/v1/erp/extensions/golf_course/config"));
        assert!(is_allowed_path("/v1/erp/staff/staff_1/clock-in"));
        assert!(is_allowed_path(
            "/v1/erp/reservations/res_1/billing-invoice"
        ));
        assert!(is_allowed_path("/v1/invoices"));
        assert!(is_allowed_path("/v1/invoices/inv_1"));
        assert!(is_allowed_path("/v1/invoices/inv_1/fulfill"));
        assert!(is_allowed_path("/v1/cancellation-fees"));
        assert!(is_allowed_path("/v1/field/client-context"));
        assert!(is_allowed_path("/v1/cancellation-fees/inv_1"));
        assert!(is_allowed_path("/v1/cancellation-fees/inv_1/fulfill"));
        assert!(is_allowed_path("/v1/cancellation-fees/inv_1/send"));
        assert!(is_allowed_path("/v1/erp/orders/order_1"));
        assert!(is_allowed_path("/v1/field/iam/users"));
        assert!(is_allowed_path("/v1/field/iam/users/invite"));
        assert!(is_allowed_path("/v1/field/iam/users/us_1"));
        assert!(is_allowed_path("/v1/field/iam/users/us_1/policies"));
        assert!(!is_allowed_path("/v1/erp/vendors"));
        assert!(!is_allowed_path("/v1/auth/users"));
        assert!(!is_allowed_path("/v1/auth/users/invite"));
        assert!(!is_allowed_path("/v1/auth/user-policies"));
        assert!(!is_allowed_path("/v1/field/iam/users/us_1/role"));
        assert!(!is_allowed_path("/v1/field/iam/users/invite/policies"));
        assert!(!is_allowed_path("/v1/field/iam"));
        assert!(!is_allowed_path("/https://example.com"));
        assert!(!is_allowed_path("/v1/erp/staff-secrets"));
        assert!(!is_allowed_path("/v1/invoices-private"));
        assert!(!is_allowed_path("/v1/invoices/inv_1/refund"));
        assert!(!is_allowed_path(
            "/v1/erp/reservations/res_1/private/billing-invoice"
        ));
        assert!(!is_allowed_path("/v1/invoices/../auth/users"));
        assert!(!is_allowed_path("/v1/invoices//fulfill"));
        assert!(!is_allowed_path("/v1/erp/orders"));
        assert!(!is_allowed_path("/v1/erp/orders/order_1/private"));
    }

    #[test]
    fn allows_only_methods_used_by_courseboard() {
        assert!(is_allowed_route(&Method::GET, "/v1/invoices"));
        assert!(is_allowed_route(&Method::POST, "/v1/invoices"));
        assert!(is_allowed_route(&Method::GET, "/v1/invoices/inv_1"));
        assert!(is_allowed_route(&Method::PATCH, "/v1/invoices/inv_1"));
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/invoices/inv_1/fulfill"
        ));
        assert!(is_allowed_route(&Method::GET, "/v1/cancellation-fees"));
        assert!(is_allowed_route(&Method::GET, "/v1/field/client-context"));
        assert!(is_allowed_route(&Method::POST, "/v1/cancellation-fees"));
        assert!(is_allowed_route(
            &Method::GET,
            "/v1/cancellation-fees/inv_1"
        ));
        assert!(is_allowed_route(
            &Method::PATCH,
            "/v1/cancellation-fees/inv_1"
        ));
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/cancellation-fees/inv_1/fulfill"
        ));
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/cancellation-fees/inv_1/send"
        ));
        assert!(is_allowed_route(
            &Method::GET,
            "/v1/cancellation-fees/templates"
        ));
        assert!(is_allowed_route(
            &Method::GET,
            "/v1/field/storefront-profile"
        ));
        assert!(is_allowed_route(
            &Method::PUT,
            "/v1/field/storefront-profile"
        ));
        assert!(!is_allowed_route(
            &Method::DELETE,
            "/v1/field/storefront-profile"
        ));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/field/storefront-profile/logo"
        ));
        assert!(!is_allowed_route(
            &Method::DELETE,
            "/v1/cancellation-fees/inv_1"
        ));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/cancellation-fees/inv_1/send"
        ));
        assert!(!is_allowed_route(
            &Method::PATCH,
            "/v1/erp/extensions/golf-course/courses/course_1"
        ));
        assert!(is_allowed_route(&Method::PATCH, "/v1/erp/staff/staff_1"));
        assert!(is_allowed_route(&Method::DELETE, "/v1/erp/staff/staff_1"));
        assert!(!is_allowed_route(
            &Method::PATCH,
            "/v1/erp/staff/staff_1/clock-in"
        ));
        // Deleting one member is allowed; wiping the roster is not a route the
        // client may reach, whatever Field would do with it.
        assert!(!is_allowed_route(&Method::DELETE, "/v1/erp/staff"));
        assert!(!is_allowed_route(
            &Method::DELETE,
            "/v1/erp/staff/staff_1/clock-in"
        ));
        assert!(!is_allowed_route(
            &Method::PATCH,
            "/v1/erp/staff/leave-requests/leave_1"
        ));
        assert!(!is_allowed_route(&Method::PUT, "/v1/erp/staff/staff_1"));
        assert!(is_allowed_route(&Method::GET, "/v1/erp/orders/order_1"));
        assert!(is_allowed_route(&Method::GET, "/v1/field/iam/users"));
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/field/iam/users/invite"
        ));
        assert!(is_allowed_route(
            &Method::PUT,
            "/v1/field/iam/users/us_1/policies"
        ));
        assert!(is_allowed_route(
            &Method::DELETE,
            "/v1/field/iam/users/us_1"
        ));
        assert!(!is_allowed_route(&Method::POST, "/v1/field/iam/users"));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/field/iam/users/invite"
        ));
        assert!(!is_allowed_route(
            &Method::PUT,
            "/v1/field/iam/users/us_1/role"
        ));
        assert!(!is_allowed_route(
            &Method::DELETE,
            "/v1/field/iam/users/us_1/policies"
        ));
        assert!(!is_allowed_route(&Method::PUT, "/v1/field/iam/users/us_1"));
        assert!(!is_allowed_route(&Method::GET, "/v1/erp/orders"));
        assert!(!is_allowed_route(&Method::DELETE, "/v1/invoices/inv_1"));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/invoices/inv_1/fulfill"
        ));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/erp/reservations/res_1/billing-invoice"
        ));
        assert!(is_allowed_route(&Method::GET, "/v1/erp/reservation-types"));
        assert!(!is_allowed_route(
            &Method::POST,
            "/v1/erp/reservation-types"
        ));
    }

    #[test]
    fn bridge_exports_allow_only_catalogue_create_list_and_csv_download() {
        for path in [
            "/v1/bridge/exports/objects",
            "/v1/bridge/exports/definitions",
            "/v1/bridge/exports/definitions/bxd_1/csv",
        ] {
            assert!(is_allowed_route(&Method::GET, path));
            for method in [Method::PUT, Method::PATCH, Method::DELETE, Method::HEAD] {
                assert!(!is_allowed_route(&method, path));
            }
        }
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/bridge/exports/definitions"
        ));
        assert!(is_allowed_route(
            &Method::POST,
            "/v1/bridge/exports/definitions/bxd_1/render"
        ));
        assert!(!is_allowed_route(
            &Method::GET,
            "/v1/bridge/exports/definitions/bxd_1/render"
        ));
        for path in [
            "/v1/bridge/exports/objects",
            "/v1/bridge/exports/definitions/bxd_1/csv",
        ] {
            assert!(!is_allowed_route(&Method::POST, path));
        }
        for path in [
            "/v1/bridge/imports/definitions",
            "/v1/bridge/exports",
            "/v1/bridge/exports/definitions/bxd_1",
            "/v1/bridge/exports/definitions/bxd_1/csv/private",
            "/v1/bridge/exports/definitions/../csv",
            "/v1/bridge/exports/definitions//csv",
            "/v1/bridge/exports/definitions/bxd_1/csv/",
            "/v1/bridge/exports/definitions-private",
        ] {
            assert!(!is_allowed_path(path));
        }
    }

    #[test]
    fn forwards_inbound_bearer_when_no_static_override() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer login-access-token"),
        );
        assert_eq!(
            outbound_authorization("/v1/invoices", None, &headers),
            Some("Bearer login-access-token")
        );
    }

    #[test]
    fn generic_invoice_routes_forward_the_caller_bearer_even_with_static_override() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer login-access-token"),
        );
        for path in [
            "/v1/invoices",
            "/v1/invoices/inv_1",
            "/v1/invoices/inv_1/fulfill",
        ] {
            assert_eq!(
                outbound_authorization(path, Some("Bearer cli-override"), &headers),
                Some("Bearer login-access-token")
            );
        }
    }

    #[test]
    fn ignores_empty_inbound_authorization() {
        let mut headers = HeaderMap::new();
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer "));
        assert_eq!(outbound_authorization("/v1/invoices", None, &headers), None);
        assert_eq!(
            outbound_authorization("/v1/invoices", Some("Bearer service-account"), &headers),
            None
        );
    }

    #[test]
    fn bridge_exports_never_fall_back_to_a_service_account() {
        for path in [
            "/v1/bridge/exports/objects",
            "/v1/bridge/exports/definitions",
            "/v1/bridge/exports/definitions/bxd_1/csv",
            "/v1/bridge/exports/definitions/bxd_1/render",
        ] {
            for authorization in [None, Some("Bearer "), Some("Basic user:password")] {
                let mut headers = HeaderMap::new();
                if let Some(value) = authorization {
                    headers.insert(header::AUTHORIZATION, HeaderValue::from_static(value));
                }
                assert_eq!(
                    outbound_authorization(path, Some("Bearer service-account"), &headers),
                    None
                );
            }
        }
    }

    #[test]
    fn bridge_exports_forward_the_verified_bearer_header() {
        let mut headers = HeaderMap::new();
        headers.insert(
            crate::COURSEBOARD_AUTHORIZATION_HEADER,
            HeaderValue::from_static("Bearer fallback-login"),
        );
        let path = "/v1/bridge/exports/definitions/bxd_1/render";
        assert_eq!(
            outbound_authorization(path, Some("Bearer service-account"), &headers),
            Some("Bearer fallback-login")
        );
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer primary-login"),
        );
        assert_eq!(
            outbound_authorization(path, Some("Bearer service-account"), &headers),
            Some("Bearer primary-login")
        );
        // An invalid primary header must not select an unverified fallback.
        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer "));
        assert_eq!(
            outbound_authorization(path, Some("Bearer service-account"), &headers),
            None
        );
    }

    #[test]
    fn cancellation_fee_routes_forward_the_caller_bearer() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer cancellation-user"),
        );
        for path in [
            "/v1/field/client-context",
            "/v1/cancellation-fees",
            "/v1/cancellation-fees/inv_1",
            "/v1/cancellation-fees/inv_1/fulfill",
            "/v1/cancellation-fees/inv_1/send",
            "/v1/cancellation-fees/templates",
            // Field checks the user's own storefront permission, never the
            // service account's, before the logo screen reads or saves it.
            "/v1/field/storefront-profile",
        ] {
            assert_eq!(
                outbound_authorization(path, Some("Bearer service-account"), &headers),
                Some("Bearer cancellation-user")
            );
        }

        headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer "));
        assert_eq!(
            outbound_authorization(
                "/v1/cancellation-fees/inv_1/send",
                Some("Bearer service-account"),
                &headers,
            ),
            None
        );
    }

    #[tokio::test]
    async fn bridge_proxy_preserves_upstream_permission_denials_with_a_service_override() {
        use axum::{body::Body, routing::any, Router};
        use std::sync::{Arc, Mutex};
        use tower::ServiceExt;

        let forwarded = Arc::new(Mutex::new(Vec::new()));
        let captured = forwarded.clone();
        let upstream = Router::new().route(
            "/v1/bridge/exports/*path",
            any(move |headers: HeaderMap| {
                let captured = captured.clone();
                async move {
                    let authorization = headers.get(header::AUTHORIZATION).cloned();
                    captured.lock().unwrap().push(authorization.clone());
                    if authorization == Some(HeaderValue::from_static("Bearer service-account")) {
                        StatusCode::OK
                    } else {
                        StatusCode::FORBIDDEN
                    }
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, upstream).await.unwrap() });
        // These routes never query CourseBoard's database.
        let pool = sqlx::mysql::MySqlPoolOptions::new()
            .connect_lazy("mysql://root@127.0.0.1:1/unused")
            .unwrap();
        let config = crate::cancellation_fees::CancellationFeeConfig {
            field_api_url: Some(format!("http://{address}")),
            field_upstream_authorization: Some("Bearer service-account".to_string()),
            ..Default::default()
        };
        let app = crate::build_router(crate::AppState::new_with_cancellation_fee_config(
            pool,
            Arc::new(crate::auth::StaticBearerVerifier::new(
                "caller-login".to_string(),
            )),
            config,
        ));
        for auth_header in [
            header::AUTHORIZATION.as_str(),
            crate::COURSEBOARD_AUTHORIZATION_HEADER,
        ] {
            for (method, path) in [
                (Method::GET, "/v1/bridge/exports/objects"),
                (Method::GET, "/v1/bridge/exports/definitions"),
                (Method::POST, "/v1/bridge/exports/definitions"),
                (Method::GET, "/v1/bridge/exports/definitions/bxd_1/csv"),
                (Method::POST, "/v1/bridge/exports/definitions/bxd_1/render"),
            ] {
                let request = axum::http::Request::builder()
                    .method(method)
                    .uri(format!("/field-api{path}"))
                    .header(auth_header, "Bearer caller-login")
                    .header("x-operator-id", "tenant_1")
                    .body(Body::empty())
                    .unwrap();
                let response = app.clone().oneshot(request).await.unwrap();
                assert_eq!(response.status(), StatusCode::FORBIDDEN, "{path}");
            }
        }
        let forwarded = forwarded.lock().unwrap();
        assert_eq!(forwarded.len(), 10);
        assert!(forwarded.iter().all(|authorization| {
            *authorization == Some(HeaderValue::from_static("Bearer caller-login"))
        }));
        server.abort();
    }
    #[test]
    fn agent_proxy_is_narrow_and_preserves_the_caller() {
        for path in [
            "/v1/field/agent/sessions",
            "/v1/field/agent/sessions/as_test/tool-result",
            "/v1/field/agent/sessions/as_test/tool-call",
        ] {
            assert!(is_allowed_route(&Method::POST, path));
            assert!(!is_allowed_route(&Method::GET, path));
            let mut headers = axum::http::HeaderMap::new();
            headers.insert(header::AUTHORIZATION, "Bearer user".parse().unwrap());
            assert_eq!(
                outbound_authorization(path, Some("Bearer service"), &headers),
                Some("Bearer user")
            );
        }
        for path in [
            "/v1/field/agent/sessions/as_test/execute",
            "/v1/field/agent/sessions/as_test/execute-request",
            "/v1/field/agent/sessions/../tool-call",
            "/v1/field/agent/run",
        ] {
            assert!(!is_allowed_route(&Method::POST, path));
        }
    }
}
