import { AgentPage } from './features/agent/AgentPage'
import { Button } from '@tachyon-sdk/native-ui'
import { ArrowLeft, MapPin } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AuthGate } from './auth/AuthGate'
import { AuthProvider } from './auth/AuthProvider'
import { EffectiveCapabilitiesProvider } from './auth/EffectiveCapabilitiesProvider'
import { CapabilityGate } from './auth/CapabilityGate'
import { AppShell } from './components/AppShell'
import { LoadingState } from './components/Page'
import { CourseMap } from './components/CourseMap'
import {
  CancellationFeeDetailPage,
  CancellationFeesPage,
  NewCancellationFeePage,
} from './features/cancellation-fees/CancellationFeesPage'
import {
  PAYMENT_PAGE_LOGO_ROUTE,
  PaymentPageLogoPage,
} from './features/cancellation-fees/PaymentPageLogoPage'
import { CommonImportsPage } from './features/golf/common-imports/CommonImportsPage'
import { ReservationDocumentPage } from './features/golf/common-imports/ReservationDocumentPage'
import { StartLedgerImportPage } from './features/golf/start-ledger-import/StartLedgerImportPage'
import { BudgetsPage } from './features/golf/BudgetsPage'
import { CaddiesPage } from './features/golf/CaddiesPage'
import { CourseSchedulePage } from './features/golf/CourseSchedulePage'
import { CoursesPage } from './features/golf/CoursesPage'
import { GolfHomePage } from './features/golf/GolfHomePage'
import { MembersPage } from './features/members/MembersPage'
import { PolicyPage } from './features/golf/PolicyPage'
import { ReservationProductsPage } from './features/golf/ReservationProductsPage'
import { SettlementPage } from './features/golf/SettlementPage'
import { SimulatorPage } from './features/golf/SimulatorPage'
import { ShiftBoardPage } from './features/golf/ShiftBoardPage'
import { LedgerPage } from './features/golf/ledger/LedgerPage'
import { ReservationReportImportPage } from './features/golf/reservation-report-import/ReservationReportImportPage'
import { TimelinePage } from './features/golf/timeline/TimelinePage'
import { CaddieDutiesPage } from './features/settings/CaddieDutiesPage'
import { CustomerGradesPage } from './features/settings/CustomerGradesPage'
import { MembershipDiscountsPage } from './features/settings/MembershipDiscountsPage'
import { MembershipPlansPage } from './features/settings/MembershipPlansPage'
import { MembershipPlayWindowsPage } from './features/settings/MembershipPlayWindowsPage'
import { ReceptionFieldsPage } from './features/settings/ReceptionFieldsPage'
import { SettingsAdvancedPage } from './features/settings/SettingsAdvancedPage'
import { CustomerDetailPage } from './features/golf/customers/CustomerDetailPage'
import { CallListPage } from './features/golf/customers/CallListPage'
import { CancellationsPage } from './features/golf/customers/CancellationsPage'
import { CustomersPage } from './features/golf/customers/CustomersPage'
import { ReceptionPage } from './features/golf/customers/reception/ReceptionPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { DataExportsPage } from './features/data-exports/DataExportsPage'
import { InsightsPage } from './features/insights/InsightsPage'
import { StaffPage } from './features/staff/StaffPage'
import { useCartUpdates } from './hooks/useCartUpdates'
import { currentRouteSearchParams, navigate, routeHref, useRoute } from './lib/router'
import { DownloadPage } from './DownloadPage'
import { PaymentPage } from './PaymentPage'
import { LegalDocumentPage } from './LegalDocumentPage'
import { MacOSTabStrip } from './components/MacOSTabStrip'
import { TenantTimezoneProvider } from './context/TenantTimezoneProvider'
import { FeatureFlagProvider } from './feature-flags/FeatureFlags'
import { FeatureDeliveryProvider } from './feature-delivery/FeatureDelivery'
import { useRouteGate } from './feature-flags/gated-routes'
import { PageMetadata } from './lib/pageMetadata'

const WS_URL = 'ws://127.0.0.1:9001/ws'

export default function App() {
  return (
    <div className="desktop-root">
      <MacOSTabStrip />
      <AppContent />
    </div>
  )
}

function AppContent() {
  const route = useRoute()

  if (route === 'download') {
    return <><PageMetadata route={route} /><DownloadPage /></>
  }

  if (route === 'privacy' || route === 'terms') {
    return <><PageMetadata route={route} /><LegalDocumentPage document={route} /></>
  }

  if (route.startsWith('pay/')) {
    return <><PageMetadata route={route} /><PaymentPage token={route.slice('pay/'.length)} /></>
  }

  const operatorWebUrl = import.meta.env.VITE_COURSEBOARD_OPERATOR_WEB_URL
  if (operatorWebUrl) return <OperatorWebRedirect href={operatorWebUrl} />

  return (
    <>
      <PageMetadata route={route} />
      <AuthProvider>
        <AuthGate renderExpiredSession={screen => (
          <AppShell route={route}>{screen}</AppShell>
        )}>
          <FeatureFlagProvider>
            <FeatureDeliveryProvider>
            <EffectiveCapabilitiesProvider>
              <TenantTimezoneProvider>
                <AppShell route={route}>
                  <CapabilityGate route={route}>
                    <RouteContent route={route} />
                  </CapabilityGate>
                </AppShell>
              </TenantTimezoneProvider>
            </EffectiveCapabilitiesProvider>
            </FeatureDeliveryProvider>
          </FeatureFlagProvider>
        </AuthGate>
      </AuthProvider>
    </>
  )
}

function OperatorWebRedirect({ href }: { href: string }) {
  const { t } = useTranslation('nav')
  useEffect(() => {
    window.location.replace(href)
  }, [href])
  return <div className="not-found-page"><p>{t('redirect.message')}</p></div>
}

function RouteContent({ route }: { route: string }) {
  // Hooks run for every route rather than beside the branch that needs them.
  const reportImportGate = useRouteGate('golf/reservation-report-import')
  const legacyTab = currentRouteSearchParams().get('tab')
  useEffect(() => {
    if (route !== 'golf/caddies/dispatch' || legacyTab !== 'duties') return
    const params = currentRouteSearchParams()
    params.delete('tab')
    window.history.replaceState(window.history.state, '', routeHref('golf/caddies/duties', params))
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, [route, legacyTab])

  if (route === 'agent') return <AgentPage />
  if (route === 'golf') return <GolfHomePage />
  if (route === 'golf/courses') return <CoursesPage />
  if (route.startsWith('golf/courses/')) {
    const segment = decodeRouteSegment(route.slice('golf/courses/'.length).split('/')[0] ?? '')
    if (segment) return <CourseSchedulePage key={segment} courseId={segment} />
  }
  // `golf/products/{serviceId}` opens that service's week; the bare route is the
  // list. `golf/reservation-products` is the older name for the same screens.
  const productsPrefix = ['golf/products', 'golf/reservation-products']
    .find(prefix => route === prefix || route.startsWith(`${prefix}/`))
  if (productsPrefix) {
    const segment = route === productsPrefix
      ? ''
      : decodeRouteSegment(route.slice(productsPrefix.length + 1))
    return <ReservationProductsPage serviceId={segment || undefined} />
  }
  if (route === 'golf/ledger') return <LedgerPage />
  if (route === 'golf/reservation-report-import/start-ledger') {
    if (reportImportGate === 'loading') return <LoadingState />
    if (reportImportGate === 'hidden') return <NotFoundPage />
    return <StartLedgerImportPage />
  }
  if (route === 'golf/reservation-report-import') {
    // Until the tenant's flag says otherwise the screen does not exist: a direct
    // link answers the same way an unknown route does, rather than showing an
    // import that the desk is not meant to have yet. The wait is held on the
    // loader so the page does not flash 404 before the first evaluation lands.
    if (reportImportGate === 'loading') return <LoadingState />
    if (reportImportGate === 'hidden') return <NotFoundPage />
    return <ReservationReportImportPage />
  }
  if (route === 'golf/timeline') return <TimelinePage />
  if (route === 'golf/insights') return <InsightsPage />
  if (route === 'golf/caddies/shifts') return <ShiftBoardPage />
  if (route === 'golf/caddies' || route.startsWith('golf/caddies/')) {
    const segment = route === 'golf/caddies'
      ? ''
      : decodeRouteSegment(route.slice('golf/caddies/'.length).split('/')[0] ?? '')
    // Keep a stable key so selecting a caddie (or switching roster/dispatch tabs)
    // updates props instead of remounting and flashing every useResource loader.
    if (segment === 'dispatch' || segment === 'duties' || segment === 'attendance' || segment === 'survey' || segment === 'payroll') {
      return <CaddiesPage key="golf/caddies" initialView={segment === 'dispatch' && legacyTab === 'duties' ? 'duties' : segment} />
    }
    return (
      <CaddiesPage
        key="golf/caddies"
        initialView="roster"
        initialProfileId={segment || undefined}
      />
    )
  }
  if (route === 'staff' || route.startsWith('staff/')) {
    const segment = route === 'staff'
      ? ''
      : decodeRouteSegment(route.slice('staff/'.length).split('/')[0] ?? '')
    // Stable key: opening a person updates props instead of remounting the list.
    return <StaffPage key="staff" staffId={segment || undefined} />
  }
  if (route === 'golf/data-imports/courseboardReservationReports/documents' || route.startsWith('golf/data-imports/courseboardReservationReports/documents/')) {
    if (reportImportGate === 'loading') return <LoadingState />
    if (reportImportGate === 'hidden') return <NotFoundPage />
    return <ReservationDocumentPage jobId={route.split('/')[4]} />
  }
  if (route === 'golf/data-imports' || route.startsWith('golf/data-imports/')) return <CommonImportsPage initialTarget={route.split('/')[2]} />
  if (route === 'golf/budgets') return <BudgetsPage />
  if (route === 'golf/policy') return <PolicyPage />
  if (route === 'golf/settlement') return <SettlementPage />
  if (route === 'golf/simulator') return <SimulatorPage />
  if (route === 'cancellation-fees') return <CancellationFeesPage />
  if (route === 'cancellation-fees/new') return <NewCancellationFeePage />
  if (route === PAYMENT_PAGE_LOGO_ROUTE) return <PaymentPageLogoPage />
  if (route.startsWith('cancellation-fees/')) {
    return <CancellationFeeDetailPage invoiceId={decodeRouteSegment(route.slice('cancellation-fees/'.length))} />
  }
  if (route === 'course-map') return <CourseMapPage />
  if (route === 'golf/customers') return <CustomersPage />
  // Before the id route: `reception` and `call-list` are screens on the ledger,
  // not customer ids.
  if (route === 'golf/customers/reception') return <ReceptionPage />
  if (route === 'golf/customers/call-list') return <CallListPage />
  if (route === 'golf/customers/cancellations') return <CancellationsPage />
  if (route.startsWith('golf/customers/')) {
    const segment = decodeRouteSegment(route.slice('golf/customers/'.length).split('/')[0] ?? '')
    if (segment) return <CustomerDetailPage key={segment} customerId={segment} />
  }
  if (route === 'settings') return <SettingsPage />
  if (route === 'settings/advanced') return <SettingsAdvancedPage />
  if (route === 'settings/data-exports') return <DataExportsPage />
  if (route === 'settings/members') return <MembersPage />
  if (route === 'settings/membership-plans') return <MembershipPlansPage />
  if (route === 'settings/membership-discounts') return <MembershipDiscountsPage />
  if (route === 'settings/membership-play-windows') return <MembershipPlayWindowsPage />
  if (route === 'settings/customer-grades') return <CustomerGradesPage />
  if (route === 'settings/caddie-duties') return <CaddieDutiesPage />
  if (route === 'settings/reception-fields') return <ReceptionFieldsPage />
  return <NotFoundPage />
}

function decodeRouteSegment(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function CourseMapPage() {
  const { t } = useTranslation('map')
  const { carts, status } = useCartUpdates(WS_URL)
  const live = status === 'online' || status === 'mock'
  return (
    <div className="course-map-page">
      <div className="map-toolbar">
        <div>
          <span className={`connection-dot ${live ? 'online' : ''}`} />
          {status === 'online'
            ? t('status.live', { n: String(carts.length) })
            : status === 'mock'
              ? t('status.mock', { n: String(carts.length) })
              : status === 'connecting'
                ? t('status.connecting')
                : t('status.offline')}
        </div>
        <span>{status === 'mock' ? t('source.mock') : t('source.desktop')}</span>
      </div>
      <div className="course-map-stage"><CourseMap carts={carts} /></div>
    </div>
  )
}

function NotFoundPage() {
  const { t } = useTranslation(['nav', 'common'])
  return (
    <div className="not-found-page">
      <MapPin />
      <h1>{t('nav:notFound.title')}</h1>
      <p>{t('nav:notFound.description')}</p>
      <Button type="button" variant="primary" onClick={() => navigate('golf')}>
        <ArrowLeft /> {t('common:action.goHome')}
      </Button>
    </div>
  )
}
