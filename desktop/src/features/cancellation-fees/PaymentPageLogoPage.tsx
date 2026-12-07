import { Button } from '@tachyon-sdk/native-ui'
import { ChevronLeft, ImageUp, Trash2 } from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../../api'
import { useCurrentTenant } from '../../auth/AuthProvider'
import { CapabilityGate } from '../../auth/CapabilityGate'
import { LoadingState, Notice, Panel, ResourceError } from '../../components/Page'
import { useResource } from '../../hooks/useResource'
import { navigate } from '../../lib/router'
import { showToast } from '../../lib/toast'
import {
  getStorefrontProfile,
  logoDataUrl,
  logoFileError,
  readLogoFile,
  saveLogo,
  type StorefrontLogo,
  type StorefrontProfile,
} from './paymentPageLogo'

export const PAYMENT_PAGE_LOGO_ROUTE = 'cancellation-fees/payment-page'

export function PaymentPageLogoPage() {
  return (
    <CapabilityGate route={PAYMENT_PAGE_LOGO_ROUTE}>
      <PaymentPageLogoContent />
    </CapabilityGate>
  )
}

function PaymentPageLogoContent() {
  const { t } = useTranslation(['cancellationFees'])
  const resource = useResource(getStorefrontProfile, [])
  return (
    <div className="page-stack">
      <Button type="button" variant="ghost" onClick={() => navigate('cancellation-fees')}>
        <ChevronLeft /> {t('cancellationFees:logo.back')}
      </Button>
      <Panel title={t('cancellationFees:logo.title')} description={t('cancellationFees:logo.description')}>
        {resource.loading && !resource.data ? <LoadingState /> : null}
        {resource.error ? <ResourceError error={resource.error} onRetry={resource.refresh} /> : null}
        {resource.data ? <LogoEditor profile={resource.data} onSaved={resource.refresh} /> : null}
      </Panel>
    </div>
  )
}

function LogoEditor({ profile, onSaved }: { profile: StorefrontProfile; onSaved: () => void }) {
  const { t } = useTranslation(['cancellationFees'])
  const tenantName = useCurrentTenant()?.name ?? ''
  const input = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState<StorefrontProfile>(profile)
  const [draft, setDraft] = useState<StorefrontLogo | null>(profile.logo ?? null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const current = saved.logo ?? null
  const changed = (draft?.dataBase64 ?? null) !== (current?.dataBase64 ?? null)

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const problem = logoFileError(file)
    if (problem) {
      setError(t(`cancellationFees:logo.error.${problem}`))
      return
    }
    setError(null)
    setDraft(await readLogoFile(file))
  }

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const next = await saveLogo(saved, draft, tenantName)
      setSaved(next)
      setDraft(next.logo ?? null)
      showToast({
        tone: 'success',
        message: t(draft ? 'cancellationFees:logo.saved' : 'cancellationFees:logo.removed'),
      })
      onSaved()
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 403
        ? t('cancellationFees:logo.error.forbidden')
        : t('cancellationFees:logo.error.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page-stack">
      <div className="payment-logo-preview" aria-live="polite">
        {draft ? (
          <img src={logoDataUrl(draft)} alt={t('cancellationFees:logo.previewAlt')} />
        ) : (
          <span className="field-hint">{t('cancellationFees:logo.empty')}</span>
        )}
      </div>
      <p className="field-hint">{t('cancellationFees:logo.hint')}</p>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={event => void pick(event)}
      />
      <div className="toolbar-row">
        <Button type="button" disabled={saving} onClick={() => input.current?.click()}>
          <ImageUp /> {t(draft ? 'cancellationFees:logo.replace' : 'cancellationFees:logo.choose')}
        </Button>
        {draft ? (
          <Button type="button" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
            <Trash2 /> {t('cancellationFees:logo.remove')}
          </Button>
        ) : null}
        <Button type="button" variant="primary" disabled={saving || !changed} onClick={() => void save()}>
          {saving ? t('cancellationFees:logo.saving') : t('cancellationFees:logo.save')}
        </Button>
      </div>
    </div>
  )
}
