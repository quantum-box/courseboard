import { MOCK_FIXTURE_DATE } from './mockFixture'
/**
 * Development auth (`VITE_COURSEBOARD_AUTH_MODE=development`) only stubs the
 * session. Feature screens still call Field API through the Vite proxy, which
 * fails or returns an empty DB unless a local Rust API is running with seed.
 *
 * When mock data is enabled, `fieldApiJson` / `fieldApiText` and CourseBoard
 * `courseboardApiJson` / `courseboardApiText` paths under `/v1/course/*`
 * short-circuit to in-memory fixtures so the UI stays browsable with the mock user.
 *
 * Enable: default ON while AUTH_MODE=development
 * Disable for a real local API: VITE_COURSEBOARD_MOCK_DATA=false
 */
import {
  generateAssignments,
  generateCaddies,
  generateReservations,
  shiftDate,
} from './mockVolume'
import {
  MAX_RECEPTION_BATCH_SHEETS,
  MAX_RECEPTION_JOB_SHEET_BYTES,
  MAX_RECEPTION_JOB_UPLOAD_BYTES,
} from '../features/golf/customers/reception/models'
import mockExportObjects from './mockExportObjects.json'
import type { ExportDefinition } from '../features/data-exports/api'
import { FIELD_ACTIONS } from '../auth/capabilityRoutes'

/** A development tenant that can exercise every protected screen. */
export const MOCK_CLIENT_CAPABILITY_ACTIONS = Object.freeze(
  Object.fromEntries(Object.values(FIELD_ACTIONS).map(action => [action, true])),
)

export function isMockFieldDataEnabled() {
  if (import.meta.env.VITE_COURSEBOARD_AUTH_MODE !== 'development') return false
  const flag = import.meta.env.VITE_COURSEBOARD_MOCK_DATA
  return flag !== 'false' && flag !== '0'
}

export type MockFieldResult<T> =
  | { kind: 'disabled' }
  | { kind: 'hit'; data: T }
  | { kind: 'error'; status: number; message: string }

type Json = Record<string, unknown> | unknown[] | string | number | boolean | null

function hit<T>(data: T): MockFieldResult<T> {
  return { kind: 'hit', data }
}

/** The facility profile the payment-page logo screen reads and saves. */
let mockStorefrontProfile: {
  displayName: string
  logo: { filename: string; contentType: string; dataBase64: string; updatedAt: string } | null
  updatedAt: string | null
  [key: string]: unknown
} = { displayName: 'デモゴルフ倶楽部', logo: null, updatedAt: null }

function error(status: number, message: string): MockFieldResult<never> {
  return { kind: 'error', status, message }
}

const TENANT_ID = () =>
  import.meta.env.VITE_COURSEBOARD_TENANT_ID
  ?? (import.meta.env.DEV ? 'courseboard_id' : '')

/**
 * The day the fixtures below are written for. Exported because the demo
 * affordance in the timeline has to send the operator to this day; a second
 * copy of the date in the page drifts the moment these fixtures move.
 */
export { MOCK_FIXTURE_DATE } from './mockFixture'

const NOW = `${MOCK_FIXTURE_DATE}T09:00:00+09:00`
const TODAY = MOCK_FIXTURE_DATE

type MockReceptionField = {
  fieldKey: string
  kind: 'standard' | 'custom'
  fieldType: string
  enabled: boolean
  required: boolean
  label: string
  customLabel: boolean
  sortOrder: number
  options: string[]
}

type MockReceptionConsentItem = {
  id: string
  consentKey: string
  label: string
  body: string | null
  required: boolean
  termsVersion: string
  active: boolean
  sortOrder: number
}

let mockReceptionFields: MockReceptionField[] = [
  {
    fieldKey: 'name',
    kind: 'standard',
    fieldType: 'text',
    enabled: true,
    required: true,
    label: '氏名',
    customLabel: false,
    sortOrder: 0,
    options: [],
  },
  {
    fieldKey: 'name_kana',
    kind: 'standard',
    fieldType: 'text',
    enabled: true,
    required: false,
    label: '氏名のふりがな（カタカナ）',
    customLabel: false,
    sortOrder: 1,
    options: [],
  },
  {
    fieldKey: 'phone',
    kind: 'standard',
    fieldType: 'tel',
    enabled: true,
    required: false,
    label: '電話番号',
    customLabel: false,
    sortOrder: 2,
    options: [],
  },
  {
    fieldKey: 'email',
    kind: 'standard',
    fieldType: 'email',
    enabled: true,
    required: false,
    label: 'メールアドレス',
    customLabel: false,
    sortOrder: 3,
    options: [],
  },
  {
    fieldKey: 'birth_date',
    kind: 'standard',
    fieldType: 'date',
    enabled: false,
    required: false,
    label: '生年月日',
    customLabel: false,
    sortOrder: 4,
    options: [],
  },
  {
    fieldKey: 'sex',
    kind: 'standard',
    fieldType: 'text',
    enabled: false,
    required: false,
    label: '性別',
    customLabel: false,
    sortOrder: 5,
    options: [],
  },
  {
    fieldKey: 'address',
    kind: 'standard',
    fieldType: 'address',
    enabled: false,
    required: false,
    label: '住所',
    customLabel: false,
    sortOrder: 6,
    options: [],
  },
]

type MockReceptionOcrJob = {
  id: string
  idempotencyKey: string
  status: 'uploading' | 'ready' | 'running' | 'completed' | 'cancelled'
  completedUnits: number
  totalUnits: number | null
  draft: { visitors: Array<Record<string, unknown>>; warnings: string[] }
  sheets: Array<{ contentType: string; size: number }>
  uploads: Array<{ storageKey: string; uploadUrl: string; expiresAt: string }>
}

const mockReceptionOcrJobs = new Map<string, MockReceptionOcrJob>()
const mockReceptionOcrJobKeys = new Map<string, string>()
let mockReceptionOcrJobSequence = 0

function mockReceptionOcrDraft(): MockReceptionOcrJob['draft'] {
  return {
    visitors: [
      {
        name: '本田 康彦',
        nameKana: 'ホンダ ヤスヒコ',
        phone: '090-1234-5678',
        email: 'honda@example.com',
        birthDate: '1978-04-03',
        sex: '男性',
        address: {
          postalCode: '100-0001',
          state: '東京都',
          city: '千代田区',
          address1: '千代田1-1-1',
          address2: 'サンプルビル',
        },
        customFields: { membership_class: '正会員', newsletter: true },
        consents: [
          { key: 'golf_antisocial_and_course_terms', accepted: true },
          { key: 'golf_cart_terms', accepted: true },
          { key: 'golf_marketing_contact', accepted: false },
          { key: 'golf_photo_release', accepted: true },
        ],
      },
      {
        name: '増田 公陽',
        nameKana: 'マスダ キミハル',
        phone: '090-2222-3333',
        consents: [
          { key: 'golf_antisocial_and_course_terms', accepted: true },
          { key: 'golf_cart_terms', accepted: false },
          { key: 'golf_marketing_contact', accepted: true },
          { key: 'golf_photo_release', accepted: false },
        ],
      },
      { name: '辻 俊行', consents: [{ key: 'golf_cart_terms', accepted: true }] },
      { phone: '080-4444-5555' },
    ],
    warnings: ['読み取れない項目があります。原本を見ながらすべての項目を確認してください。'],
  }
}

function mockReceptionOcrJobResponse(job: MockReceptionOcrJob, includeUploads = false) {
  return {
    id: job.id,
    status: job.status,
    completedUnits: job.completedUnits,
    totalUnits: job.totalUnits,
    draft: job.draft,
    ...(includeUploads ? { uploads: job.uploads } : {}),
  }
}

function cloneMockReceptionFields() {
  return mockReceptionFields.map(field => ({ ...field, options: [...field.options] }))
}

let mockReceptionConsentItems: MockReceptionConsentItem[] = [
  {
    id: 'mci_golf_antisocial_and_course_terms',
    consentKey: 'golf_antisocial_and_course_terms',
    label: '反社会的勢力でないことの表明・ゴルフ場利用約款の遵守',
    body: null,
    required: true,
    termsVersion: '1',
    active: true,
    sortOrder: 0,
  },
  {
    id: 'mci_golf_cart_terms',
    consentKey: 'golf_cart_terms',
    label: 'カート利用約款の遵守',
    body: null,
    required: false,
    termsVersion: '1',
    active: true,
    sortOrder: 1,
  },
  {
    id: 'mci_golf_marketing_contact',
    consentKey: 'golf_marketing_contact',
    label: 'クラブからの情報提供を受け取る',
    body: null,
    required: false,
    termsVersion: '1',
    active: true,
    sortOrder: 2,
  },
  {
    id: 'mci_golf_photo_release',
    consentKey: 'golf_photo_release',
    label: 'クラブ便りへの写真掲載に同意する',
    body: 'クラブ便りや公式サイトにプレー中の写真を掲載することがあります。',
    required: false,
    termsVersion: '1',
    active: true,
    sortOrder: 3,
  },
]

/** Mirrors the backend's `next_terms_version`: only a wholly numeric version counts up. */
export function nextMockTermsVersion(current: string) {
  const trimmed = current.trim()
  // The backend counts up a u32 and treats anything larger as opaque.
  if (/^\d+$/.test(trimmed) && Number(trimmed) < 4294967295) return String(Number(trimmed) + 1)
  return trimmed ? `${trimmed}.1` : '1'
}

function cloneMockReceptionConsentItems() {
  return mockReceptionConsentItems.map(item => ({ ...item }))
}

/** `YYYY-MM-DD`, `days` after the fixture day. */
function daysAfterFixture(days: number): string {
  return shiftDate(MOCK_FIXTURE_DATE, days)
}

/**
 * The club beyond the hand-written few: a full roster, a month of tee sheets,
 * and the assignments already made. See `mockVolume.ts` for why.
 */
const generatedRoster = generateCaddies()

let mockReservationPolicy: Record<string, unknown> = {
  tenantId: 'courseboard_id',
  reservationTypeId: 'golf_standard',
  defaultHoles: 18,
  maxPlayersPerTeeTime: 4,
  cartPolicy: 'optional',
  memberDepositBps: 2000,
  guestDepositBps: 3000,
  cutoffHours: 48,
  policyHooksJson: {
    selfLock: {
      enabled: true,
      windows: [{ weekdays: ['sat', 'sun'], start: '06:00', end: '10:00' }],
    },
    spendJudgment: {
      enabled: true,
      minPerPlayer: 12000,
      action: 'review',
    },
  },
  metadataJson: {},
  updatedAt: NOW,
}

// Course names and hole counts follow the clubs' official course guides.
// Operating hours and intervals below are local demonstration settings.
const mockCourses = [
  { id: 'course_soranuma', name: '真駒内CC 空沼 OUT', shortName: '空沼OUT', holeCount: 9 },
  { id: 'course_soranuma_in', name: '真駒内CC 空沼 IN', shortName: '空沼IN', holeCount: 9 },
  { id: 'course_moiwa', name: '真駒内CC 藻岩 OUT', shortName: '藻岩OUT', holeCount: 9 },
  { id: 'course_moiwa_in', name: '真駒内CC 藻岩 IN', shortName: '藻岩IN', holeCount: 9 },
  { id: 'course_east', name: '滝のCC 東コース', shortName: '滝の東', holeCount: 9 },
  { id: 'course_center', name: '滝のCC 中コース', shortName: '滝の中', holeCount: 9 },
  { id: 'course_west', name: '滝のCC 西コース', shortName: '滝の西', holeCount: 9 },
  { id: 'course_hill', name: '羊ヶ丘CC OUT', shortName: '羊ヶ丘OUT', holeCount: 9 },
  { id: 'course_hill_in', name: '羊ヶ丘CC IN', shortName: '羊ヶ丘IN', holeCount: 9 },
].map(course => ({
  ...course, timezone: 'Asia/Tokyo',
  businessHoursJson: { open: '07:00', close: '17:00' },
  startIntervalMinutes: 8, isActive: true, createdAt: NOW, updatedAt: NOW,
}))

/** The club's own bookings for the month around the fixture day. */
const generatedReservations = generateReservations(MOCK_FIXTURE_DATE, mockCourses)
// Add a denser second layer only into empty start times. Existing IDs stay stable.
const occupiedSampleStarts = new Set(generatedReservations.map(row => `${row.golfCourseId}:${row.teeTime}`))
const additionalReservations = generateReservations(MOCK_FIXTURE_DATE, mockCourses, {
  seed: 11072026, densityScale: 0.7, idPrefix: 'res_extra_november',
}).filter(row => !occupiedSampleStarts.has(`${row.golfCourseId}:${row.teeTime}`))


type MockReservationReportEntry = {
  id: string
  sourceCourseKey: string
  sourceCourseName: string
  golfCourseId: string | null
  date: string
  dayPart: 'morning' | 'afternoon'
  groupCount: number
  caddieAttachedGroupCount: number
  sourceFileSha256: string
  updatedAt: string
}

const MOCK_RESERVATION_REPORT_SOURCE = 'daily_reservation_status_xlsx'
const MOCK_RESERVATION_REPORT_FACILITIES = [
  { sourceCourseKey: '真駒内', sourceCourseName: '真駒内\n36H' },
  { sourceCourseKey: '滝の', sourceCourseName: '滝の\n27H' },
  { sourceCourseKey: '羊ケ丘', sourceCourseName: '羊ケ丘\n18H' },
] as const

function mockReservationReportRows(year: number) {
  const rows: Array<{
    sourceCourseKey: string
    sourceCourseName: string
    date: string
    dayPart: 'morning' | 'afternoon'
    groupCount: number
    caddieAttachedGroupCount: number
  }> = []
  let index = 0
  for (let day = 1; day <= 31; day += 1) {
    const date = `${year}-07-${String(day).padStart(2, '0')}`
    for (const facility of MOCK_RESERVATION_REPORT_FACILITIES) {
      for (const dayPart of ['morning', 'afternoon'] as const) {
        // Keep the mock totals stable for UI and idempotency checks: 186 rows,
        // 6,314 groups, and 2,476 caddie-attached groups.
        rows.push({
          ...facility,
          date,
          dayPart,
          groupCount: 34 - (index < 10 ? 1 : 0),
          caddieAttachedGroupCount: 13 + (index < 58 ? 1 : 0),
        })
        index += 1
      }
    }
  }
  return rows
}

// Initialized after the shared sessionStorage helper below. Keeping the read
// below that helper also lets Vite hot reload restore imported rows instead of
// falling back while the storage-key constant is still in its temporal dead zone.
let mockReservationReportEntries: MockReservationReportEntry[] = []

function productCourseIds(product: { golfCourseIds?: string[] | null; golfCourseId: string | null }) {
  if (product.golfCourseIds) return product.golfCourseIds
  return product.golfCourseId ? [product.golfCourseId] : []
}

const mockProducts: Array<{
  id: string
  tenantId: string
  extensionKey: string
  reservationServiceId: string
  displayName: string | null
  /** Courses the plan is sold on; the scalar below is its one-course alias. */
  golfCourseIds?: string[] | null
  golfCourseId: string | null
  playType: string
  holeCount: number
  expectedDurationMinutes: number
  createdAt: string
  updatedAt: string
}> = [
  { key: 'soranuma', name: '真駒内CC 空沼', courses: ['course_soranuma', 'course_soranuma_in'] },
  { key: 'moiwa', name: '真駒内CC 藻岩', courses: ['course_moiwa', 'course_moiwa_in'] },
  { key: 'takino', name: '滝のCC', courses: ['course_east', 'course_center', 'course_west'] },
  { key: 'hitsujigaoka', name: '羊ヶ丘CC', courses: ['course_hill', 'course_hill_in'] },
].flatMap(club => [
  { key: 'caddie-18', label: '18H キャディ付き', type: 'caddie', holes: 18, minutes: 270 },
  { key: 'self-18', label: '18H セルフ', type: 'self', holes: 18, minutes: 240 },
  { key: 'early-self', label: '早朝18Hスルー・セルフ', type: 'self', holes: 18, minutes: 240 },
  { key: 'caddie-18-pm', label: '午後18Hスルー・キャディ付き', type: 'caddie', holes: 18, minutes: 240 },
  { key: 'self-9', label: '午後ハーフ9H・セルフ', type: 'self', holes: 9, minutes: 120 },
  ...(club.key === 'takino' ? [{ key: 'caddie-27', label: '27H キャディ付き', type: 'caddie', holes: 27, minutes: 390 }] : []),
].map(plan => ({
  id: `product_${club.key}_${plan.key}`,
  tenantId: 'courseboard_id', extensionKey: 'golf_course',
  reservationServiceId: club.key === 'takino' && ['caddie-18', 'self-18', 'caddie-18-pm'].includes(plan.key)
    ? `svc:${plan.key}` : `svc:${club.key}-${plan.key}`,
  displayName: `${club.name} ${plan.label}`, golfCourseIds: club.courses,
  golfCourseId: club.courses.length === 1 ? club.courses[0]! : null,
  playType: plan.type, holeCount: plan.holes, expectedDurationMinutes: plan.minutes,
  createdAt: NOW, updatedAt: NOW,
})))

/**
 * How far ahead the club sells, as the golf extension config would hold it.
 *
 * The real value lives in the tenant config and is read by the API; the fixture
 * keeps it here so saving a week can answer with the date it opened the book to.
 * Either a rolling day count or a named closing date, the same two shapes the
 * config stores.
 */
let mockBookingHorizon: { mode: 'days'; days: number } | { mode: 'through'; through: string } = {
  mode: 'days',
  days: 180,
}

/** One start per interval across every band whose weekday falls in the range. */
function mockGeneratedStarts(courseId: string, fromIso: string, toIso: string) {
  const rules = mockSchedulesByCourse[courseId] ?? []
  const from = new Date(fromIso)
  const to = new Date(toIso)
  const days = Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000)) + 1
  let created = 0
  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(from.getTime() + offset * 86_400_000)
    const weekday = day.getUTCDay()
    rules
      .filter(rule => rule.weekday === weekday)
      .forEach(rule => {
        const [startHour, startMinute] = rule.startTime.split(':').map(Number)
        const [endHour, endMinute] = rule.endTime.split(':').map(Number)
        const span = (endHour * 60 + endMinute) - (startHour * 60 + startMinute)
        if (span > 0 && rule.slotIntervalMinutes > 0) {
          created += Math.floor(span / rule.slotIntervalMinutes) + 1
        }
      })
  }
  return created
}

function mockBookableThrough(horizon = mockBookingHorizon) {
  if (horizon.mode === 'through') return horizon.through
  const through = new Date(`${TODAY}T00:00:00Z`)
  through.setUTCDate(through.getUTCDate() + horizon.days)
  return through.toISOString().slice(0, 10)
}

function mockHorizonResponse(horizon = mockBookingHorizon) {
  const bookableThrough = mockBookableThrough(horizon)
  return {
    mode: horizon.mode,
    days: horizon.mode === 'days' ? horizon.days : null,
    through: horizon.mode === 'through' ? horizon.through : null,
    bookableThrough,
    generatedThrough: Object.fromEntries(
      Object.keys(mockSchedulesByCourse).map(courseId => [courseId, bookableThrough]),
    ),
  }
}

const mockSchedulesByCourse: Record<string, Array<{
  id: string
  weekday: number
  startTime: string
  endTime: string
  capacity: number
  slotIntervalMinutes: number
}>> = Object.fromEntries(mockCourses.map(course => [course.id,
  Array.from({ length: 7 }, (_, weekday) => ({
    id: `rule_${course.id}_${weekday}`, weekday, startTime: '07:00', endTime: '14:00',
    capacity: 1, slotIntervalMinutes: course.startIntervalMinutes,
  })),
]))

const mockSlotsByService: Record<string, Array<{
  id: string
  golfReservationProductId: string
  weekday: number
  startTime: string
  endTime: string
  maxGroups: number
  maxPlayers: number
}>> = {
  'svc:caddie-18': [
    {
      id: 'slot_caddie_weekday',
      golfReservationProductId: 'product_caddie_18',
      weekday: 1,
      startTime: '07:30',
      endTime: '14:00',
      maxGroups: 4,
      maxPlayers: 16,
    },
  ],
  'svc:caddie-18-pm': [
    {
      id: 'slot_caddie_east_pm',
      golfReservationProductId: 'product_caddie_east_pm',
      weekday: 4,
      startTime: '12:00',
      endTime: '15:00',
      maxGroups: 2,
      maxPlayers: 8,
    },
  ],
  'svc:self-18': [
    {
      id: 'slot_self_weekday',
      golfReservationProductId: 'product_self_18',
      weekday: 1,
      startTime: '07:00',
      endTime: '15:00',
      maxGroups: 6,
      maxPlayers: 24,
    },
  ],
}

const mockCaddies = [
  {
    id: 'caddie_aya',
    displayName: '佐藤 彩',
    staffId: 'staff_aya',
    staffReferenceType: 'erp_staff',
    staffReferenceId: 'staff_aya',
    active: true,
    skillLevel: 'veteran',
    rank: 'A',
    monthlyContractRounds: 20,
    canTwoRounds: true,
    desiredIncome: 280000,
    employmentStatus: 'active',
    baseFeeAmount: 0,
    currency: 'JPY',
    maxRoundsPerDay: 2,
    ratingAverage: 4.8,
    ratingCount: 42,
  },
  {
    id: 'caddie_ken',
    displayName: '渡辺 健',
    staffId: 'staff_ken',
    staffReferenceType: 'erp_staff',
    staffReferenceId: 'staff_ken',
    active: true,
    skillLevel: 'regular',
    rank: 'B',
    monthlyContractRounds: 16,
    canTwoRounds: false,
    desiredIncome: 220000,
    employmentStatus: 'active',
    baseFeeAmount: 0,
    currency: 'JPY',
    maxRoundsPerDay: 1,
    ratingAverage: 4.4,
    ratingCount: 18,
  },
  {
    id: 'caddie_mika',
    displayName: '田中 美香',
    staffId: 'staff_mika',
    staffReferenceType: 'erp_staff',
    staffReferenceId: 'staff_mika',
    active: true,
    skillLevel: 'veteran',
    rank: 'A',
    monthlyContractRounds: 18,
    canTwoRounds: true,
    desiredIncome: 260000,
    employmentStatus: 'active',
    baseFeeAmount: 11500,
    currency: 'JPY',
    maxRoundsPerDay: 2,
    ratingAverage: 4.7,
    ratingCount: 31,
  },
  {
    id: 'caddie_hiro',
    displayName: '中村 浩',
    staffId: 'staff_hiro',
    staffReferenceType: 'erp_staff',
    staffReferenceId: 'staff_hiro',
    active: true,
    skillLevel: 'regular',
    rank: 'B',
    monthlyContractRounds: 14,
    canTwoRounds: true,
    desiredIncome: 210000,
    employmentStatus: 'active',
    baseFeeAmount: 0,
    currency: 'JPY',
    maxRoundsPerDay: 2,
    ratingAverage: 4.2,
    ratingCount: 12,
  },
  {
    id: 'caddie_yuki',
    displayName: '伊藤 優希',
    staffId: 'staff_yuki',
    staffReferenceType: 'erp_staff',
    staffReferenceId: 'staff_yuki',
    active: true,
    skillLevel: 'junior',
    rank: 'C',
    monthlyContractRounds: 12,
    canTwoRounds: false,
    desiredIncome: 180000,
    employmentStatus: 'active',
    baseFeeAmount: 0,
    currency: 'JPY',
    maxRoundsPerDay: 1,
    ratingAverage: 4.0,
    ratingCount: 6,
  },
  // The rest of the club. The five above each stand for a situation worth
  // looking at; these are the volume a real board carries.
  ...generatedRoster.caddies,
]

type MockStaffMember = {
  id: string
  name: string
  active: boolean
  employmentStatus: string
  employmentType: string
  hiredAt?: string | null
  contractEndDate?: string | null
  phone?: string | null
  email?: string | null
  attributesJson?: unknown
}

/**
 * The status Field would store, given what a request named.
 *
 * `employmentStatus` outranks `active` upstream, so a request naming both is
 * resolved the same way here — otherwise a client that still sends the flag
 * would look correct against the mock and retire people against Field.
 */
function mockEmploymentStatus(status: unknown, active: unknown) {
  if (status != null) {
    const folded = String(status).trim().toLowerCase()
    if (folded === 'on_leave' || folded === 'leave' || folded === 'suspended') return 'on_leave'
    if (folded === 'retired' || folded === 'resigned' || folded === 'inactive') return 'retired'
    return 'active'
  }
  return active === false ? 'retired' : 'active'
}

/** The whole payroll, not just the caddies: the roster screen shows both. */
const mockStaff: MockStaffMember[] = [
  {
    id: 'staff_aya',
    name: '佐藤 彩',
    active: true,
    employmentType: 'part_time',
    hiredAt: '2024-04-01',
    phone: '011-000-0000',
    attributesJson: { payrollCode: 'A-17' },
  },
  { id: 'staff_ken', name: '渡辺 健', active: true, employmentType: 'part_time' },
  { id: 'staff_mika', name: '田中 美香', active: true, employmentType: 'part_time' },
  { id: 'staff_hiro', name: '中村 浩', active: true, employmentType: 'part_time' },
  { id: 'staff_yuki', name: '伊藤 優希', active: true, employmentType: 'part_time' },
  { id: 'staff_kitchen', name: '小林 大輔', active: true, employmentType: 'full_time' },
  { id: 'staff_front', name: '松本 里奈', active: true, employmentType: 'full_time' },
  { id: 'staff_green', name: '吉田 誠', active: true, employmentType: 'full_time' },
  // One of each standing, so the roster's filter has something to separate.
  {
    id: 'staff_leave',
    name: '小川 早苗',
    employmentStatus: 'on_leave',
    employmentType: 'full_time',
  },
  { id: 'staff_retired', name: '高橋 一', active: false, employmentType: 'part_time' },
  ...generatedRoster.staff,
].map(member => {
  const record = member as Partial<MockStaffMember> & { id: string; name: string }
  // Field derives `active` from the status, so the fixtures cannot disagree
  // about somebody the way two hand-written fields would.
  const employmentStatus = mockEmploymentStatus(record.employmentStatus, record.active)
  return {
    hiredAt: null,
    contractEndDate: null,
    phone: null,
    email: null,
    attributesJson: null,
    ...record,
    employmentType: record.employmentType ?? 'part_time',
    employmentStatus,
    active: employmentStatus === 'active',
  } satisfies MockStaffMember
})

/** Tenant members mirroring the Field IAM surface `GET /v1/field/iam/users`. */
const mockIamCustomPolicies = [
  // The basic roles are part of the catalogue now, not constants the client
  // holds. Names match Field's auth manifest, which is what a real tenant's
  // catalogue returns.
  { id: 'pol_role_admin', name: 'field:admin', description: 'テナント全体の管理' },
  { id: 'pol_role_staff', name: 'field:staff', description: '日々の業務操作' },
  { id: 'pol_role_viewer', name: 'field:viewer', description: '閲覧のみ' },
  { id: 'pol_cancellation_fee_viewer', name: 'field:CancellationFeeViewer', description: 'Read cancellation-fee invoices only' },
  { id: 'pol_cancellation_fee_billing', name: 'field:CancellationFeeBilling', description: 'Read, create, update, and send cancellation-fee invoices only' },
  { id: 'pol_caddie_viewer', name: 'キャディ管理閲覧者', description: '名簿・配置・勤怠・給与の閲覧' },
  { id: 'pol_caddie_admin', name: 'キャディ管理管理者', description: '名簿・配置・勤怠・給与の作成・更新' },
  { id: 'pol_billing_viewer', name: '経理閲覧者', description: '予算・精算・キャンセル料の閲覧' },
  { id: 'pol_billing_admin', name: '経理管理者', description: '予算・精算・キャンセル料の作成・更新' },
  // The golf roles from `.tachyon/manifests/tachyonfield-golf-auth.yml`, with
  // the manifest's English descriptions the way the real catalogue carries
  // them — the screen is expected to replace both with its own wording.
  { id: 'pol_golf_manager', name: 'field-extension:golf:manager', description: 'Full golf operations - everything the golf roles cover. Member management stays with the Field administrator role' },
  { id: 'pol_golf_reception', name: 'field-extension:golf:reception', description: 'Front-desk work - take and change reservations, manage the tee sheet, register customers and memberships' },
  { id: 'pol_golf_caddie_master', name: 'field-extension:golf:caddie-master', description: 'Caddie operations - rosters, assignments, availability, and shift planning' },
  { id: 'pol_golf_accounting', name: 'field-extension:golf:accounting', description: 'Golf accounting - settlement and payroll summaries, fee simulation, cancellation fee collection. Reservations stay read-only' },
  { id: 'pol_golf_viewer', name: 'field-extension:golf:viewer', description: 'Read-only access to the golf board - tee sheet, reservations, caddies, shifts, and fee simulation' },
]

const mockIamMembers: Array<{
  id: string
  email: string | null
  name: string | null
  role: string | null
  isOwner: boolean
  customPolicyIds: string[]
  tenants: string[]
}> = [
  {
    id: 'local-operator',
    name: 'Local operator',
    email: 'operator@example.com',
    role: null,
    isOwner: true,
    customPolicyIds: [],
    tenants: ['courseboard_id'],
  },
  {
    id: 'user_front_manager',
    name: '高橋 誠',
    email: 'makoto@example.com',
    role: 'field:admin',
    isOwner: false,
    customPolicyIds: ['pol_billing_admin'],
    tenants: ['courseboard_id'],
  },
  {
    id: 'user_front_staff',
    name: '鈴木 里奈',
    email: 'rina@example.com',
    role: 'field:staff',
    isOwner: false,
    customPolicyIds: ['pol_caddie_viewer', 'pol_billing_viewer'],
    tenants: ['courseboard_id'],
  },
  {
    id: 'user_viewer',
    name: '木村 大地',
    email: 'daichi@example.com',
    role: 'field:viewer',
    isOwner: false,
    customPolicyIds: [],
    tenants: ['courseboard_id'],
  },
]

const IAM_ROLE_BY_REQUEST: Record<string, string> = {
  admin: 'field:admin',
  staff: 'field:staff',
  viewer: 'field:viewer',
}

/** Keyed by catalogue id, the way the real API resolves a role now. */
const IAM_ROLE_BY_POLICY_ID: Record<string, string> = {
  pol_role_admin: 'field:admin',
  pol_role_staff: 'field:staff',
  pol_role_viewer: 'field:viewer',
}

/** Split a flat policy list into (role, customPolicyIds) like the Field API. */
function splitMockPolicyIds(policyIds: string[]): { role: string | null; customPolicyIds: string[] } | { error: string } {
  let role: string | null = null
  const customPolicyIds: string[] = []
  for (const policyId of policyIds) {
    const mapped = IAM_ROLE_BY_POLICY_ID[policyId]
    if (mapped) {
      if (role && role !== mapped) return { error: 'at most one role policy can be attached' }
      role = mapped
    } else if (mockIamCustomPolicies.some(policy => policy.id === policyId)) {
      if (!customPolicyIds.includes(policyId)) customPolicyIds.push(policyId)
    } else {
      return { error: `custom policies are not available for this Field tenant: ${policyId}` }
    }
  }
  return { role, customPolicyIds }
}


/**
 * Writes the ledger makes, kept across reloads.
 *
 * Fixtures are in-memory, which is right for read-only ones: the day always
 * starts the same. Writes are different — a demo where arranging the board and
 * reloading loses the arrangement teaches that the feature does not persist,
 * which is the opposite of what the API does. sessionStorage, so a new tab is
 * still a clean day.
 */
const MOCK_WRITE_STORAGE_KEY = `courseboard.mock.ledgerWrites.${MOCK_FIXTURE_DATE}.sapporo-staffed`

function loadMockWrites<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(`${MOCK_WRITE_STORAGE_KEY}.${key}`)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function saveMockWrites(key: string, value: unknown) {
  try {
    sessionStorage.setItem(`${MOCK_WRITE_STORAGE_KEY}.${key}`, JSON.stringify(value))
  } catch {
    // ignore storage failures
  }
}

mockReservationReportEntries = loadMockWrites('reservationReportEntries', [])

/** The club's column order, as arranged during the session. */
const mockCourseOrder: string[] = loadMockWrites<string[]>('courseOrder', mockCourses.map(course => course.id))

/** The booking form's visitor categories, as the settings screen arranges them. */
const mockPlayerTagOptions: string[] = loadMockWrites<string[]>('playerTagOptions', ['共通', '優待', 'WEB'])

/** The jobs a caddie is put on when they have no round, as settings arranges them. */
const mockCaddieDuties: string[] = loadMockWrites<string[]>('caddieDuties', [
  'コース整備',
  '練習場',
  'フロント補助',
])

type MockCaddieDuty = {
  id: string
  caddieProfileId: string
  date: string
  dutyLabel: string
  /** `HH:MM` in the club's own clock; `00:00`–`24:00` is the whole day. */
  startTime: string
  endTime: string
  allDay: boolean
  note: string | null
  updatedBy: string | null
}

/** `09:00` → `540`, so the mock can refuse overlaps the way the API does. */
function dutyMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0
}

/** The days already filed against those jobs. */
const mockCaddieDutyAssignments: MockCaddieDuty[] = loadMockWrites<MockCaddieDuty[]>(
  'caddieDutyAssignments',
  [],
)

/** The simulator's pricing inputs, as the tax panel sets them. */
const mockPricingSettings = loadMockWrites<{
  prefecture: string | null
  taxGrade: string | null
  taxableRatio: number
  priceElasticity: number
  fixedCostPerDay: number
  variableCostPerVisitor: number
}>('pricingSettings', {
  prefecture: 'hokkaido',
  taxGrade: null,
  taxableRatio: 0.85,
  priceElasticity: -1.2,
  fixedCostPerDay: 300000,
  variableCostPerVisitor: 1500,
})

/** What one round pays at each rank, as the payroll screen sets it. */
const mockRankFees = loadMockWrites<{
  a: number
  b: number
  c: number
  d: number
  currency: string
}>('caddieRankFees', { a: 12_000, b: 11_000, c: 10_000, d: 9_000, currency: 'JPY' })

const mockRankFeeChanges = loadMockWrites<Array<{
  id: number
  previous: typeof mockRankFees | null
  fees: typeof mockRankFees
  changedRanks: string[]
  note: string | null
  changedBy: string | null
  changedByName: string | null
  changedAt: string
}>>('caddieRankFeeChanges', [])

/** Caddies moved onto their rank fee during the session, newest first. */
const mockFeeChanges: Array<{
  id: number
  caddieProfileId: string
  rank: string
  previousFee: number
  newFee: number
  rankFee: number
  currency: string
  note?: string
  changedAt: string
}> = loadMockWrites('caddieFeeChanges', [])

/** What moving each caddie with a fee of their own onto their rank would do. */
function mockFeeAlignmentPreview() {
  const effectOrder = { cut: 0, raise: 1, unchanged: 2 } as const
  const candidates = mockCaddies
    .filter(profile => profile.baseFeeAmount > 0)
    .map(profile => {
      const rank = profile.rank as 'A' | 'B' | 'C' | 'D'
      const rankFee = mockRankFees[rank.toLowerCase() as 'a' | 'b' | 'c' | 'd']
      const difference = rankFee - profile.baseFeeAmount
      const effect: keyof typeof effectOrder = difference === 0 ? 'unchanged' : difference > 0 ? 'raise' : 'cut'
      return {
        caddieProfileId: profile.id,
        displayName: profile.displayName,
        active: profile.active,
        rank,
        ownFee: profile.baseFeeAmount,
        rankFee,
        difference,
        effect,
      }
    })
    .sort((left, right) => effectOrder[left.effect] - effectOrder[right.effect]
      || Math.abs(right.difference) - Math.abs(left.difference))
  return {
    // The mock table always counts as saved, so the flow can be walked through.
    rankFeesConfirmed: true,
    fees: { ...mockRankFees },
    candidates,
    recentChanges: mockFeeChanges.map(change => ({
      ...change,
      displayName: mockCaddies.find(profile => profile.id === change.caddieProfileId)?.displayName,
    })),
  }
}

/**
 * The same arithmetic the API does: a caddie's own fee wins when they have one,
 * otherwise their rank decides, and the month is that times the rounds worked.
 */
function payrollRow(profile: (typeof mockCaddies)[number]) {
  const rank = profile.rank as 'A' | 'B' | 'C' | 'D'
  const rankFee = mockRankFees[rank.toLowerCase() as 'a' | 'b' | 'c' | 'd']
  const feeOverridden = profile.baseFeeAmount > 0
  const roundFee = feeOverridden ? profile.baseFeeAmount : rankFee
  const assignedRounds = profile.id === 'caddie_aya' ? 12 : 8
  return {
    caddieProfileId: profile.id,
    displayName: profile.displayName,
    staffId: profile.staffId,
    workedMinutes: profile.id === 'caddie_aya' ? 2_400 : 1_600,
    shiftedMinutes: profile.id === 'caddie_aya' ? 2_520 : 1_680,
    assignedRounds,
    rank,
    roundFee,
    feeOverridden,
    feeTotal: roundFee * assignedRounds,
    roundsWithoutClockIn: 0,
    openClockIn: false,
    currency: mockRankFees.currency,
  }
}


/** Desk marks the mock day starts with, and anything written during the session. */
const mockSlotMarks: Array<{
  golfCourseId: string
  date: string
  teeTime: string
  kind: 'closed' | 'special_rate'
  label?: string
  note?: string
}> = loadMockWrites('slotMarks', [
  { golfCourseId: 'course_east', date: TODAY, teeTime: '07:24', kind: 'special_rate', label: '特別料金' },
  { golfCourseId: 'course_east', date: TODAY, teeTime: '07:32', kind: 'closed', label: '売り止め' },
])

/** Shift-request filing deadline per `YYYY-MM`, and anything set during the session. */
const mockAvailabilityDeadlines: Record<string, string> = loadMockWrites('availabilityDeadlines', {})

type MockAvailability = {
  id: string
  caddieProfileId: string
  date: string
  status: string
  twoRoundRequest: boolean
  healthNote: string | null
  updatedAt: string
}

/**
 * Day-off requests filed or withdrawn during the session, by `caddie:date`.
 *
 * The generated fixture still supplies the month's texture; these sit on top
 * of it. A withdrawn day is kept as `null` so a fixture row does not come back
 * after the delete.
 */
const mockAvailabilityWrites: Record<string, MockAvailability | null> = loadMockWrites(
  'caddieAvailabilities',
  {},
)

function availabilityKey(caddieProfileId: string, date: string) {
  return `${caddieProfileId}:${date}`
}

function storeAvailability(body: Record<string, unknown> | undefined): MockAvailability {
  const caddieProfileId = String(body?.caddieProfileId ?? '')
  const date = String(body?.date ?? TODAY)
  const healthNote = typeof body?.healthNote === 'string' && body.healthNote.trim()
    ? body.healthNote
    : null
  const record: MockAvailability = {
    id: `avail_${caddieProfileId || 'caddie'}_${date}`,
    caddieProfileId,
    date,
    status: String(body?.status ?? 'available'),
    twoRoundRequest: Boolean(body?.twoRoundRequest),
    healthNote,
    updatedAt: NOW,
  }
  mockAvailabilityWrites[availabilityKey(caddieProfileId, date)] = record
  saveMockWrites('caddieAvailabilities', mockAvailabilityWrites)
  return record
}

function withdrawAvailability(caddieProfileId: string, date: string) {
  mockAvailabilityWrites[availabilityKey(caddieProfileId, date)] = null
  saveMockWrites('caddieAvailabilities', mockAvailabilityWrites)
}

/** Lays the session's writes over generated rows for the given dates. */
function withAvailabilityWrites(
  generated: Array<Record<string, unknown>>,
  dates: string[],
  caddieProfileId: string | null,
) {
  const inRange = new Set(dates)
  const merged = new Map<string, Record<string, unknown>>()
  for (const row of generated) {
    merged.set(availabilityKey(String(row.caddieProfileId), String(row.date)), row)
  }
  for (const [key, record] of Object.entries(mockAvailabilityWrites)) {
    if (record === null) {
      merged.delete(key)
    } else if (inRange.has(record.date)) {
      merged.set(key, { ...record })
    }
  }
  return [...merged.values()]
    .filter(row => !caddieProfileId || row.caddieProfileId === caddieProfileId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
}

/** Group detail entered during the session, by reservation id. */
const mockParties: Record<string, unknown> = loadMockWrites('parties', {})

/** Plans moved onto a booking this session, by reservation id. */
const mockPlans: Record<string, string> = loadMockWrites('plans', {})

/** Callers and headcounts corrected this session, by reservation id. */
const mockBookings: Record<string, { partyName: string; partySize: number }> = loadMockWrites(
  'bookings',
  {},
)

/**
 * A booking with the group detail entered this session laid over its fixture.
 *
 * Applied at read time rather than mutated into the fixture, so a reload starts
 * from the same day and still shows what was typed into it.
 */
function withStoredParty(booking: MockTeeReservation): Omit<MockTeeReservation, 'prepaymentPolicy'> {
  const party = mockParties[booking.id]
  // The real tee-sheet DTO does not expose Field's checkout policy.
  const { prepaymentPolicy: _prepaymentPolicy, ...publicBooking } = booking
  return party ? { ...publicBooking, party: party as Record<string, unknown> } : publicBooking
}

/** The tee times a course's opening hours and interval imply. */
function mockSlotTimes(course: { businessHoursJson: { open: string; close: string }; startIntervalMinutes: number }) {
  const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
  const times: string[] = []
  const end = toMinutes(course.businessHoursJson.close)
  for (
    let cursor = toMinutes(course.businessHoursJson.open);
    cursor < end;
    cursor += course.startIntervalMinutes
  ) {
    times.push(
      `${String(Math.floor(cursor / 60)).padStart(2, '0')}:${String(cursor % 60).padStart(2, '0')}`,
    )
  }
  return times
}

function isMockDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function isMockTeeTime(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  return Boolean(match && Number(match[1]) < 24 && Number(match[2]) < 60)
}

/** Generated mock inventory counts groups, like Field's resource time slots. */
const MOCK_SLOT_CAPACITY = 2

/** Canonical Field inventory id exposed on a CourseBoard ledger column. */
function mockReservationResourceId(golfCourseId: string) {
  return `res_${golfCourseId.replace(/^course_/, '')}`
}

type MockTeeReservation = {
  id: string
  reservationNumber: string
  reservationServiceId: string | null
  displayName: string | null
  golfCourseId: string
  courseName: string
  teeTime: string
  durationMinutes: number
  playType: 'caddie' | 'self'
  partySize: number
  partyName: string
  status: string
  holes: number
  notes?: string
  party?: Record<string, unknown>
  /** CourseBoard sends this to Field for a desk booking; it is not a public tee-sheet field. */
  prepaymentPolicy?: 'none'
}

/** Day board fixtures for the operations timeline (tee sheet + caddy lanes). */
const initialMockTeeReservations = [
  {
    id: 'res_mock_1',
    reservationNumber: 'R-2026-0100',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T07:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '山田組',
    status: 'on_course',
    holes: 18,
    notes: 'VIP会員',
    party: {
      competitionName: '山田会',
      organizer: '山田 太郎',
      groupNumber: 1,
      players: [
        { name: '山田 太郎', tag: '共通' },
        { name: '增田 公陽', tag: '共通' },
        { name: '木澤 岳志', tag: '優待' },
        { name: '谷川 南海' },
      ],
    },
  },
  {
    id: 'res_mock_2',
    reservationNumber: 'R-2026-0101',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T07:08:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 3,
    partyName: '鈴木組',
    status: 'checked_in',
    holes: 18,
    party: {
      competitionName: '山田会',
      groupNumber: 2,
      players: [{ name: '鈴木 一郎', tag: '共通' }],
    },
  },
  {
    id: 'res_mock_3',
    reservationNumber: 'R-2026-0102',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T07:16:00+09:00`,
    durationMinutes: 240,
    playType: 'self',
    partySize: 4,
    partyName: '当日受付',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_4',
    reservationNumber: 'R-2026-0103',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T08:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '高橋組',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_5',
    reservationNumber: 'R-2026-0104',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T08:08:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 2,
    partyName: '法人A',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_6',
    reservationNumber: 'R-2026-0105',
    golfCourseId: 'course_west',
    courseName: '西コース',
    teeTime: `${TODAY}T07:30:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '木村組',
    status: 'on_course',
    holes: 18,
  },
  {
    id: 'res_mock_7',
    reservationNumber: 'R-2026-0106',
    golfCourseId: 'course_west',
    courseName: '西コース',
    teeTime: `${TODAY}T08:30:00+09:00`,
    durationMinutes: 240,
    playType: 'self',
    partySize: 3,
    partyName: 'Web予約',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_8',
    reservationNumber: 'R-2026-0107',
    golfCourseId: 'course_west',
    courseName: '西コース',
    teeTime: `${TODAY}T09:30:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '中村組',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_9',
    reservationNumber: 'R-2026-0108',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T10:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '午後クラブ',
    status: 'confirmed',
    holes: 18,
    notes: 'ベテランキャディ希望',
  },
  {
    id: 'res_mock_10',
    reservationNumber: 'R-2026-0109',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T11:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 3,
    partyName: 'レディース',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_11',
    reservationNumber: 'R-2026-0110',
    golfCourseId: 'course_west',
    courseName: '西コース',
    teeTime: `${TODAY}T13:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '午後会員',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_12',
    reservationNumber: 'R-2026-0111',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T14:00:00+09:00`,
    durationMinutes: 240,
    playType: 'self',
    partySize: 4,
    partyName: 'トワイライト',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_13',
    reservationNumber: 'R-2026-0112',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${TODAY}T08:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 3,
    partyName: '佐藤組',
    status: 'confirmed',
    holes: 18,
  },
  // Caddies are named days ahead, so the fixtures carry groups past today —
  // otherwise the week and fortnight views have nothing to show.
  {
    id: 'res_mock_14',
    reservationNumber: 'R-2026-0113',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${daysAfterFixture(1)}T09:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '山本組',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_15',
    reservationNumber: 'R-2026-0114',
    golfCourseId: 'course_west',
    courseName: '西コース',
    teeTime: `${daysAfterFixture(3)}T07:40:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 3,
    partyName: '木村組',
    status: 'confirmed',
    holes: 18,
  },
  {
    id: 'res_mock_16',
    reservationNumber: 'R-2026-0115',
    golfCourseId: 'course_east',
    courseName: '東コース',
    teeTime: `${daysAfterFixture(9)}T08:00:00+09:00`,
    durationMinutes: 270,
    playType: 'caddie',
    partySize: 4,
    partyName: '法人C',
    status: 'confirmed',
    holes: 18,
  },
  // A month of the club's own bookings around the fixture day. Without them a
  // day board holds a dozen groups, and nothing on these screens is read the
  // way it is read at sixty.
  ...generatedReservations,
  ...additionalReservations,
].map(item => {
  const course = mockCourses.find(course => course.id === item.golfCourseId)!
  const product = mockProducts.find(product => product.playType === item.playType
    && product.holeCount === 18 && productCourseIds(product).includes(item.golfCourseId))!
  return { ...item, courseName: course.name, reservationServiceId: product.reservationServiceId,
    displayName: product.displayName }
}) as MockTeeReservation[]

/** Reservations created or cancelled at the desk, kept across reloads in this tab. */
const mockTeeReservations = loadMockWrites<MockTeeReservation[]>(
  'teeReservations',
  initialMockTeeReservations,
)
// Keep desk edits and assignments while upgrading existing local sessions.
const existingReservationIds = new Set(mockTeeReservations.map(row => row.id))
for (const row of initialMockTeeReservations) {
  if (row.id.startsWith('res_extra_november_') && !existingReservationIds.has(row.id)) {
    mockTeeReservations.push(row)
  }
}

function datesBetween(from: string, to: string): string[] {
  const results: string[] = []
  const cursor = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (cursor <= end && results.length < 62) {
    results.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return results
}

/**
 * A long unbroken run for one caddie (2026-07-13..19) so the shift board's
 * consecutive-days warning has something to point at in development.
 */
const mockStreakAssignments = ['13', '14', '15', '16', '17', '18', '19'].map(day => ({
  id: `assign_streak_${day}`,
  caddieProfileId: 'caddie_aya',
  reservationId: `res_streak_${day}`,
  roundReference: `R-2026-07${day}`,
  scheduledAt: `2026-07-${day}T07:30:00+09:00`,
  status: 'assigned',
  assignmentRole: 'primary',
  feeAmount: 12000,
  feeCurrency: 'JPY',
  recommendationScore: null,
  nominatedBy: null,
  notes: null,
  metadataJson: null,
}))

const mockAssignments = loadMockWrites('caddieAssignments', [
  ...mockStreakAssignments,
  {
    id: 'assign_mock_1',
    caddieProfileId: 'caddie_aya',
    reservationId: 'res_mock_1',
    roundReference: 'R-2026-0100',
    scheduledAt: `${TODAY}T07:00:00+09:00`,
    durationMinutes: 270,
    status: 'in_progress',
    assignmentRole: 'primary',
    feeAmount: 12000,
    feeCurrency: 'JPY',
    recommendationScore: 0.94,
    nominatedBy: 'mock',
    notes: '午前主担当',
  },
  {
    id: 'assign_mock_2',
    caddieProfileId: 'caddie_ken',
    reservationId: 'res_mock_2',
    roundReference: 'R-2026-0101',
    scheduledAt: `${TODAY}T07:08:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 10000,
    feeCurrency: 'JPY',
    recommendationScore: 0.88,
    nominatedBy: 'mock',
    notes: null,
  },
  {
    id: 'assign_mock_3',
    caddieProfileId: 'caddie_mika',
    reservationId: 'res_mock_4',
    roundReference: 'R-2026-0103',
    scheduledAt: `${TODAY}T08:00:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 11500,
    feeCurrency: 'JPY',
    recommendationScore: 0.91,
    nominatedBy: 'mock',
    notes: null,
  },
  {
    id: 'assign_mock_4',
    caddieProfileId: 'caddie_hiro',
    reservationId: 'res_mock_5',
    roundReference: 'R-2026-0104',
    scheduledAt: `${TODAY}T08:08:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 10000,
    feeCurrency: 'JPY',
    recommendationScore: 0.8,
    nominatedBy: 'mock',
    notes: null,
  },
  {
    id: 'assign_mock_5',
    caddieProfileId: 'caddie_yuki',
    reservationId: 'res_mock_6',
    roundReference: 'R-2026-0105',
    scheduledAt: `${TODAY}T07:30:00+09:00`,
    durationMinutes: 270,
    status: 'in_progress',
    assignmentRole: 'primary',
    feeAmount: 9000,
    feeCurrency: 'JPY',
    recommendationScore: 0.76,
    nominatedBy: 'mock',
    notes: null,
  },
  {
    id: 'assign_mock_6',
    caddieProfileId: 'caddie_aya',
    reservationId: 'res_mock_11',
    roundReference: 'R-2026-0110',
    scheduledAt: `${TODAY}T13:00:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 12000,
    feeCurrency: 'JPY',
    recommendationScore: 0.93,
    nominatedBy: 'mock',
    notes: '午後2ラウンド目',
  },
  {
    id: 'assign_mock_7',
    caddieProfileId: 'caddie_mika',
    reservationId: 'res_mock_10',
    roundReference: 'R-2026-0109',
    scheduledAt: `${TODAY}T11:00:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 11500,
    feeCurrency: 'JPY',
    recommendationScore: 0.9,
    nominatedBy: 'mock',
    notes: null,
  },
  {
    id: 'assign_mock_8',
    caddieProfileId: 'caddie_hiro',
    reservationId: 'res_mock_8',
    roundReference: 'R-2026-0107',
    scheduledAt: `${TODAY}T09:30:00+09:00`,
    durationMinutes: 270,
    status: 'assigned',
    assignmentRole: 'primary',
    feeAmount: 10000,
    feeCurrency: 'JPY',
    recommendationScore: 0.84,
    nominatedBy: 'mock',
    notes: 'デモ用: 直前ラウンドと時間帯が重複',
  },
  // What the club has already decided: settled through tomorrow, thinning out
  // after that. The far days are what the fortnight view is for.
  ...generateAssignments(
    MOCK_FIXTURE_DATE,
    generatedReservations,
    generatedRoster.caddies.filter(caddie => caddie.active).map(caddie => caddie.id),
  ),
])

type MockInvoice = {
  id: string
  tenantId: string
  invoiceNumber: string
  clientId: string
  clientName: string | null
  clientEmail: string | null
  clientPhone: string | null
  /**
   * The recipient as Field records them. Only an unregistered bill-to carries
   * a snapshot, and for one raised without SMS it is the only place the guest's
   * number survives — `clientPhone` is the delivery destination, not the
   * recipient's contact detail.
   */
  billTo?: {
    kind: string
    snapshot?: { name?: string | null; phone?: string | null; email?: string | null } | null
  } | null
  lineItems: Array<{
    description: string
    quantity: number
    unitPrice: number
    amount: number
  }>
  dueDate: string
  status: 'Draft' | 'Sent' | 'SendFailed' | 'Paid' | 'Overdue'
  currency: string
  subtotalAmount: number
  taxAmount: number
  totalAmount: number
  paymentLinkUrl: string | null
  paymentLinkStatus: 'Pending' | 'Ready' | 'Failed' | null
  emailDeliveryStatus: 'Pending' | 'Sent' | 'Failed' | null
  smsDeliveryStatus: 'Pending' | 'Sent' | 'Failed' | null
  emailDeliveryFailureCode?: string | null
  smsDeliveryFailureCode?: string | null
  notes: string | null
  sentAt: string | null
  paidAt?: string | null
  createdAt: string
  updatedAt: string
}

const mockInvoices: MockInvoice[] = [
  {
    id: 'inv_mock_001',
    tenantId: 'courseboard_id',
    invoiceNumber: 'CF-2026-0001',
    clientId: 'client_mock_1',
    clientName: 'Taro Yamada',
    clientEmail: 'taro@example.com',
    clientPhone: '09012345678',
    lineItems: [
      {
        description: 'キャンセル料 (東コース / 2026-07-10)',
        quantity: 1,
        unitPrice: 11000,
        amount: 11000,
      },
    ],
    dueDate: '2099-12-31',
    status: 'Sent',
    currency: 'JPY',
    subtotalAmount: 11000,
    taxAmount: 0,
    totalAmount: 11000,
    paymentLinkUrl: 'https://example.com/pay/mock',
    paymentLinkStatus: 'Ready',
    emailDeliveryStatus: 'Sent',
    smsDeliveryStatus: 'Sent',
    notes: '[courseboard:cancellation-fee] mock invoice',
    sentAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  },
  // The state operators actually report: the payment link is ready, the email
  // never ran, and the SMS was refused upstream. Kept as a fixture so the
  // failure copy — which names the fix, not just `Failed` — has somewhere to
  // render without a live tenant that is missing the send permission.
  {
    id: 'inv_mock_002',
    tenantId: 'courseboard_id',
    invoiceNumber: 'CF-2026-0002',
    clientId: 'client_mock_2',
    clientName: 'Hanako Suzuki',
    clientEmail: null,
    clientPhone: '+819087654321',
    lineItems: [
      {
        description: 'キャンセル料 (西コース / 2026-07-12)',
        quantity: 1,
        unitPrice: 5500,
        amount: 5500,
      },
    ],
    dueDate: '2099-12-31',
    status: 'SendFailed',
    currency: 'JPY',
    subtotalAmount: 5500,
    taxAmount: 0,
    totalAmount: 5500,
    paymentLinkUrl: 'https://example.com/pay/mock-2',
    paymentLinkStatus: 'Ready',
    emailDeliveryStatus: null,
    smsDeliveryStatus: 'Failed',
    smsDeliveryFailureCode: 'PermissionDenied',
    notes: '[courseboard:cancellation-fee] mock invoice',
    sentAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'inv_mock_overdue',
    tenantId: 'courseboard_id',
    invoiceNumber: 'CF-2026-0003',
    clientId: 'client_mock_overdue',
    clientName: 'Overdue Demo Customer',
    clientEmail: 'overdue@example.com',
    clientPhone: null,
    lineItems: [
      {
        description: 'キャンセル料 (期限超過のデモ)',
        quantity: 1,
        unitPrice: 7700,
        amount: 7700,
      },
    ],
    dueDate: '2000-01-01',
    // The saved state deliberately stays Sent. CourseBoard must derive the
    // overdue display state from dueDate and the tenant clock.
    status: 'Sent',
    currency: 'JPY',
    subtotalAmount: 7700,
    taxAmount: 0,
    totalAmount: 7700,
    paymentLinkUrl: 'https://example.com/pay/mock-overdue',
    paymentLinkStatus: 'Ready',
    emailDeliveryStatus: 'Sent',
    smsDeliveryStatus: null,
    notes: '[courseboard:cancellation-fee] overdue fixture',
    sentAt: NOW,
    paidAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'inv_mock_paid',
    tenantId: 'courseboard_id',
    invoiceNumber: 'CF-2026-0004',
    clientId: 'client_mock_paid',
    clientName: 'Paid Demo Customer',
    clientEmail: 'paid@example.com',
    clientPhone: null,
    lineItems: [
      {
        description: 'キャンセル料 (入金済みのデモ)',
        quantity: 1,
        unitPrice: 8800,
        amount: 8800,
      },
    ],
    dueDate: '2000-01-01',
    status: 'Paid',
    currency: 'JPY',
    subtotalAmount: 8800,
    taxAmount: 0,
    totalAmount: 8800,
    paymentLinkUrl: 'https://example.com/pay/mock-paid',
    paymentLinkStatus: 'Ready',
    emailDeliveryStatus: 'Sent',
    smsDeliveryStatus: null,
    notes: '[courseboard:cancellation-fee] paid fixture',
    sentAt: NOW,
    paidAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  },
]

let mockInvoiceSequence = mockInvoices.length + 1

const MOCK_EDITABLE_INVOICE_STATUSES = new Set<MockInvoice['status']>([
  'Draft',
  'Sent',
  'SendFailed',
  'Overdue',
])

function cloneMockInvoice(invoice: MockInvoice) {
  return {
    ...invoice,
    lineItems: invoice.lineItems.map(item => ({ ...item })),
  }
}

function items<T>(values: T[]) {
  return { items: values }
}

/**
 * A month of cancellations, as the collection list reads them.
 *
 * Dated from the real day rather than the fixture day, because the screen opens
 * on "the last 30 days" of whenever it is being looked at.
 *
 * Two of the rows carry no ledger link, which is the case the club actually
 * spends its mornings on: somebody rang, gave a name and gave up a tee time.
 * One of them gave no name at all.
 */
function mockReservationCancellations(): Array<Record<string, unknown>> {
  const daysAgo = (days: number) => {
    const date = new Date(Date.now() - days * 86_400_000)
    return date.toISOString().slice(0, 10)
  }
  return [
    {
      reservationId: 'res_mock_cancel_1',
      reservationNumber: 'R-2026-0101',
      customerId: 'cus_honda',
      customerName: '本田 康彦',
      customerPhone: '090-1234-5678',
      customerEmail: 'honda@example.com',
      billable: true,
      playedOn: daysAgo(3),
      players: 4,
      bookingAmount: 48_000,
      reason: 'no_contact',
      reasonNote: '当日連絡がつかず',
      feeExpected: true,
      noticeDays: 0,
      feeState: 'unsettled',
      cancelledAt: `${daysAgo(3)}T00:10:00Z`,
    },
    {
      reservationId: 'res_mock_cancel_2',
      reservationNumber: 'R-2026-0104',
      customerId: 'cus_honda',
      customerName: '本田 康彦',
      customerPhone: '090-1234-5678',
      customerEmail: 'honda@example.com',
      billable: true,
      playedOn: daysAgo(9),
      players: 2,
      bookingAmount: 24_000,
      reason: 'personal',
      feeExpected: true,
      noticeDays: 1,
      feeState: 'unsettled',
      cancelledAt: `${daysAgo(10)}T08:00:00Z`,
    },
    {
      // Taken over the phone under a name nobody linked to the ledger.
      reservationId: 'res_mock_cancel_3',
      reservationNumber: 'R-2026-0117',
      customerName: '増田 公陽',
      billable: false,
      playedOn: daysAgo(5),
      players: 2,
      bookingAmount: 26_000,
      reason: 'no_contact',
      reasonNote: '電話のみの予約',
      feeExpected: true,
      noticeDays: 0,
      feeState: 'unsettled',
      cancelledAt: `${daysAgo(5)}T01:00:00Z`,
    },
    {
      // Not even a name: the row the sheet cannot address until somebody types
      // one into it.
      reservationId: 'res_mock_cancel_4',
      reservationNumber: 'R-2026-0121',
      billable: false,
      playedOn: daysAgo(12),
      players: 1,
      reason: 'no_contact',
      feeExpected: true,
      noticeDays: 0,
      feeState: 'unsettled',
      cancelledAt: `${daysAgo(12)}T02:30:00Z`,
    },
  ]
}

/** What the mock has been told about the fees, so a billed row drops out. */
const mockCancellationFeeDecisions = new Map<string, Record<string, unknown>>()

/**
 * The customer ledger, and the memberships held against it.
 *
 * Mutable because the whole point of the screens above them is adding a
 * customer the desk could not find and granting a membership on the spot; a
 * frozen fixture would let the forms be looked at but not walked through.
 * A reload starts clean, same as the rest of this file.
 */
/**
 * One person's play, for the mock ledger.
 *
 * Keyed by customer so the screen shows a regular, a first-timer, and somebody
 * whose history is longer than one page — the three readings the panel has to
 * get right, and the ones a single sample row would never exercise.
 */
function mockVisitHistory(customerId: string) {
  const rows = mockVisitRows(customerId)
  const played = rows.filter(row => row.kind === 'visited')
  const priced = played.filter(row => row.amount > 0)
  const pricedPlayers = priced.reduce((total, row) => total + row.players, 0)
  const totalAmount = played.reduce((total, row) => total + row.amount, 0)
  // Never truncated: the server pages a customer's history to the end, so a
  // partial read is the rare failure the unit tests cover rather than what a
  // desk sees.
  const truncated = false
  return {
    items: rows,
    summary: {
      visits: played.length,
      players: played.reduce((total, row) => total + row.players, 0),
      totalAmount,
      unpricedVisits: played.length - priced.length,
      spendPerPlayer: pricedPlayers > 0 ? Math.floor(totalAmount / pricedPlayers) : null,
      cancelled: rows.filter(row => row.kind === 'cancelled').length,
      noShows: rows.filter(row => row.kind === 'no_show').length,
      upcoming: rows.filter(row => row.kind === 'upcoming').length,
      // Withheld while truncated, exactly as the server withholds it: the
      // oldest row read is not the first round played.
      firstVisitAt: truncated ? null : (played.at(-1)?.startsAt ?? null),
      lastVisitAt: played[0]?.startsAt ?? null,
    },
    truncated,
    ...mockGrade(played.length, pricedPlayers > 0 ? Math.floor(totalAmount / pricedPlayers) : null, truncated),
  }
}

/** The same four-way verdict the server answers with. */
function mockGrade(visits: number, spendPerPlayer: number | null, truncated: boolean) {
  if (mockGradeRules.length === 0) return { grade: 'not_configured' }
  if (truncated) return { grade: 'unknown' }
  const reached = mockGradeRules.find(
    rule =>
      visits >= rule.minVisits
      && (rule.minSpendPerPlayer == null
        || (spendPerPlayer != null && spendPerPlayer >= rule.minSpendPerPlayer)),
  )
  return reached ? { grade: 'graded', gradeName: reached.name } : { grade: 'below_lowest' }
}

const mockGradeRules: Array<{
  name: string
  minVisits: number
  minSpendPerPlayer?: number | null
  minTotalAmount?: number | null
}> = [
  { name: 'ゴールド', minVisits: 24, minSpendPerPlayer: 15_000 },
  { name: 'シルバー', minVisits: 12 },
  { name: 'ブロンズ', minVisits: 2 },
]

function mockVisitRows(customerId: string) {
  const visit = (
    id: string,
    startsAt: string,
    kind: string,
    players: number,
    amount: number,
    courseId = 'course_east',
  ) => ({
    reservationId: `res_${id}`,
    reservationNumber: `R-2026-${id}`,
    startsAt,
    courseId,
    players,
    amount,
    currency: 'JPY',
    kind,
    status: kind === 'visited' ? 'completed' : kind,
  })

  if (customerId === 'cus_honda') {
    // The regular: books ahead, plays monthly, cancels once in a while.
    return [
      visit('0812', '2026-08-12T00:00:00Z', 'upcoming', 4, 62_000),
      visit('0704', '2026-07-04T00:00:00Z', 'visited', 4, 58_000, 'course_west'),
      visit('0620', '2026-06-20T00:00:00Z', 'cancelled', 4, 0),
      visit('0530', '2026-05-30T00:00:00Z', 'visited', 3, 42_000),
      // Booked before CourseBoard carried the amount across: the row the
      // spend-per-player metric has to leave out rather than average in.
      visit('0418', '2026-04-18T00:00:00Z', 'visited', 4, 0),
    ]
  }
  if (customerId === 'cus_masuda') {
    return [
      visit('0711', '2026-07-11T00:00:00Z', 'no_show', 2, 28_000),
      visit('0509', '2026-05-09T00:00:00Z', 'visited', 2, 30_000),
    ]
  }
  // Everybody else is the first-time visitor, which is most of the ledger.
  return []
}

const mockCustomers: Array<Record<string, unknown>> = [
  {
    id: 'cus_honda',
    name: '本田 康彦',
    nameKana: 'ホンダ ヤスヒコ',
    phone: '090-1234-5678',
    email: 'honda@example.com',
  },
  {
    id: 'cus_masuda',
    name: '増田 公陽',
    nameKana: 'マスダ キミハル',
    phone: '090-2222-3333',
  },
  // No phone and no email: the walk-in nobody would otherwise write down.
  // PLT-3358 is what makes this row possible at all.
  { id: 'cus_tsuji', name: '辻 俊行', nameKana: 'ツジ トシユキ' },
]

const mockMembershipPlans: Array<Record<string, unknown>> = [
  {
    id: 'plan_full',
    name: '正会員',
    feeJpy: 120000,
    active: true,
    sortOrder: 0,
  },
  {
    id: 'plan_weekday',
    name: '平日会員',
    feeJpy: 60000,
    validDays: 365,
    active: true,
    sortOrder: 1,
  },
  // Retired, and still held by a member below: the settings screen has to show
  // it, the booking screens must not offer it.
  {
    id: 'plan_shareholder',
    name: '株主会員',
    active: false,
    sortOrder: 2,
  },
]

/** customerId → planId. Absent means visitor, which is not a lesser state. */
const mockMembershipAssignments = new Map<string, string>([
  ['cus_honda', 'plan_full'],
  ['cus_tsuji', 'plan_shareholder'],
])

/** Member numbers, as the credential registry would hold them. */
const mockMemberNumbers = new Map<string, string>([['cus_honda', 'A-1024']])

function mockMembershipOf(customerId: string) {
  const planId = mockMembershipAssignments.get(customerId)
  const plan = planId
    ? mockMembershipPlans.find(candidate => candidate.id === planId)
    : undefined
  const memberNumber = mockMemberNumbers.get(customerId)
  return {
    customerId,
    // Mirrors the server: whether someone is a member is decided in one place
    // and reported, never re-derived by the client from the plan's presence.
    isMember: Boolean(plan),
    ...(plan ? { plan, startedOn: '2026-04-01' } : {}),
    ...(memberNumber ? { memberNumber } : {}),
  }
}

type MockCustomerSearch = {
  name: string | null
  phone: string | null
  email: string | null
}

function mockPhoneDigits(value: string) {
  return value
    .replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xFEE0))
    .replace(/[^0-9]/g, '')
}

/** Mirrors Field's separate name/kana, phone, and exact-email filters. */
function mockCustomerMatches(customer: Record<string, unknown>, search: MockCustomerSearch) {
  if (search.name) {
    const needle = search.name.toLowerCase()
    const names = [customer.name, customer.nameKana]
      .filter((value): value is string => typeof value === 'string')
      .map(value => value.toLowerCase())
    if (!names.some(value => value.includes(needle))) return false
  }

  if (search.phone) {
    const needle = mockPhoneDigits(search.phone)
    const phone = typeof customer.phone === 'string' ? mockPhoneDigits(customer.phone) : ''
    if (!needle || !phone.includes(needle)) return false
  }

  if (search.email) {
    if (customer.email !== search.email) return false
  }

  return Boolean(search.name || search.phone || search.email)
}

function pathnameOf(path: string) {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return normalized.split('?')[0] ?? normalized
}

function methodOf(init?: RequestInit) {
  return (init?.method ?? 'GET').toUpperCase()
}

function parseBody(init?: RequestInit): unknown {
  if (typeof init?.body !== 'string' || !init.body) return undefined
  try {
    return JSON.parse(init.body) as unknown
  } catch {
    return undefined
  }
}

function multipartText(init: RequestInit | undefined, key: string) {
  if (typeof FormData === 'undefined' || !(init?.body instanceof FormData)) return undefined
  const value = init.body.get(key)
  return typeof value === 'string' ? value : undefined
}

/**
 * The turn a scanned PDF may be read at, as the API accepts it. Absent is the
 * ordinary case: the field is only sent when the operator turns the page.
 */
function isMockPdfRotation(value: string | undefined) {
  return value === undefined || ['0', '90', '180', '270'].includes(value.trim())
}

function notSupported(action: string): MockFieldResult<never> {
  return error(
    501,
    `Mock Field API does not support ${action}. Set VITE_COURSEBOARD_MOCK_DATA=false to use a real API.`,
  )
}

function extensionStatus() {
  return items([
    {
      extensionKey: 'golf_course',
      name: 'Golf Course',
      version: '0.1.0-mock',
      registryStatus: 'published',
      tenantStatus: 'enabled',
      configVersion: 1,
      configJson: {
        defaultCurrency: 'JPY',
        timezone: 'Asia/Tokyo',
      },
      validation: { valid: true, errors: [] },
      updatedAt: NOW,
    },
  ])
}

function settlementReport(yearMonth: string) {
  const [year, month] = yearMonth.split('-').map(Number)
  const startDate = `${yearMonth}-01`
  const endDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
  const reservationIds = ['res_mock_1', 'res_mock_2']
  return {
    period: { yearMonth, startDate, endDate },
    reservations: {
      grossAmount: 1_280_000,
      collectedAmount: 1_150_000,
      refundedAmount: 40_000,
      paymentPendingAmount: 90_000,
      reservationCount: 86,
    },
    caddieFees: {
      total: 420_000,
      assignmentCount: 72,
      currency: 'JPY',
    },
    cancellations: {
      feeOutstandingAmount: 11_000,
      count: 1,
    },
    square: {
      paymentsTotal: 1_150_000,
      refundsTotal: 40_000,
      unreconciledLines: 0,
      warning: null,
    },
    drilldown: {
      reservationIds,
      reservationItems: reservationIds.flatMap(id => {
        const reservation = mockTeeReservations.find(item => item.id === id)
        return reservation ? [{
          reservationId: reservation.id,
          reservationNumber: reservation.reservationNumber,
          customerName: reservation.partyName,
          teeTime: `${yearMonth}${reservation.teeTime.slice(7)}`,
          courseName: reservation.courseName,
        }] : []
      }),
      reservationDetailsUnavailable: false,
      unpaidCancellationReservationIds: ['res_mock_cancel_1'],
      unpaidCancellationItems: [
        {
          reservationId: 'res_mock_cancel_1',
          reservationNumber: 'R-2026-0101',
          cancellationFeeAmount: 11_000,
          checkoutUrl: 'https://example.com/pay/mock',
          linkIssued: true,
          paymentStatus: 'pending',
          invoiceId: 'inv_mock_001',
        },
      ],
    },
  }
}

function dailyBudgets(from: string, to: string, golfCourseId?: string | null) {
  const courseIds = golfCourseId
    ? [golfCourseId]
    : mockCourses.map(course => course.id)
  const start = new Date(`${from}T00:00:00+09:00`)
  const end = new Date(`${to}T00:00:00+09:00`)
  const itemsOut = []
  for (
    let cursor = new Date(start);
    cursor <= end;
    cursor.setDate(cursor.getDate() + 1)
  ) {
    const date = cursor.toISOString().slice(0, 10)
    for (const courseId of courseIds) {
      itemsOut.push({
        id: `budget_${courseId}_${date}`,
        golfCourseId: courseId,
        date,
        targetRevenue: 180_000,
        targetAverageSpend: 18_000,
        targetCaddyAttachedRatio: 0.65,
        updatedAt: NOW,
      })
    }
  }
  return items(itemsOut)
}

function achievements(from: string, to: string) {
  const budgets = dailyBudgets(from, to).items as Array<{
    id: string
    golfCourseId: string
    date: string
    targetRevenue: number
    targetAverageSpend: number
    targetCaddyAttachedRatio: number
  }>
  return items(budgets.map(budget => ({
    date: budget.date,
    targetRevenue: budget.targetRevenue,
    actualRevenue: Math.round(budget.targetRevenue * 0.86),
    revenueAchievementRate: 0.86,
    targetAverageSpend: budget.targetAverageSpend,
    actualAverageSpend: Math.round(budget.targetAverageSpend * 0.9),
    targetCaddyAttachedRatio: budget.targetCaddyAttachedRatio,
    actualCaddyAttachedRatio: 0.58,
    reservationCount: 12,
    playerCount: 44,
  })))
}

/**
 * Map CourseBoard course-api paths onto the shared mock fixtures that originally
 * lived under Field `/v1/erp/extensions/golf-course/*`.
 */
function normalizeMockPath(pathname: string): string {
  if (!pathname.startsWith('/v1/course/')) return pathname

  // CourseBoard-native paths with dedicated mock branches.
  if (
    pathname === '/v1/course/tee-sheet'
    || pathname === '/v1/course/extension-status'
    || pathname === '/v1/course/config'
    // Confirmed shifts and the balance board are CourseBoard's own data, with
    // nothing behind them in Field to map onto.
    || pathname === '/v1/course/caddie-assignments/release-day'
    || pathname === '/v1/course/caddie-shifts'
    || pathname === '/v1/course/caddie-course-supply'
    || pathname === '/v1/course/caddie-reinforcements'
    || pathname === '/v1/course/caddie-shift-rules'
    // Rank fees are a golf pay rule, kept in the extension config rather than
    // behind a Field endpoint of their own.
    || pathname === '/v1/course/caddie-rank-fees'
    // Moving caddies onto their rank fee writes CourseBoard's own change log.
    || pathname === '/v1/course/caddie-fee-alignment'
    // The caddie survey is a Field Forms form CourseBoard builds; the mock
    // shows it as not made yet.
    || pathname === '/v1/course/caddie-survey'
    // Pricing inputs are CourseBoard's own row (ADR-0009).
    || pathname === '/v1/course/pricing-settings'
    // So are the booking form's visitor categories, and the grade ladder.
    || pathname === '/v1/course/player-tag-options'
    // Moving a round is CourseBoard's own operation: Field has no endpoint
    // that applies the day's checks, which is the whole point of it.
    || pathname.match(/^\/v1\/course\/caddie-assignments\/[^/]+\/reassignment$/) !== null
    // Non-round caddie work is CourseBoard's own row (ADR-0009).
    || pathname === '/v1/course/caddie-duties'
    || pathname === '/v1/course/caddie-duty-assignments'
    || pathname.startsWith('/v1/course/caddie-duty-assignments/')
    // Cancelled bookings and what became of the fee are CourseBoard's own
    // rows: Field keeps only the fact that a reservation was cancelled.
    || pathname === '/v1/course/reservation-cancellations'
    || pathname === '/v1/course/reservation-cancellations/fees'
    || pathname === '/v1/course/customer-grade-rules'
    || pathname === '/v1/course/membership-discounts'
    || pathname === '/v1/course/membership-play-windows'
    || pathname.startsWith('/v1/course/caddie-shifts/')
    || pathname.startsWith('/v1/course/caddie-shift-plans/')
    // The customer ledger and the memberships against it live in Field's own
    // generic surfaces, not under the golf extension, so there is no
    // `/v1/erp/extensions/golf-course/*` path to map these onto.
    || pathname === '/v1/course/customers'
    || pathname === '/v1/course/membership-plans'
    || pathname.startsWith('/v1/course/customers/')
    || pathname.startsWith('/v1/course/membership-plans/')
  ) {
    return pathname
  }

  const direct: Record<string, string> = {
    '/v1/course/courses': '/v1/erp/extensions/golf-course/courses',
    '/v1/course/resources': '/v1/erp/extensions/golf-course/resources',
    '/v1/course/reservation-products': '/v1/erp/extensions/golf-course/reservation-products',
    '/v1/course/caddie-profiles': '/v1/erp/extensions/golf-course/caddie-profiles',
    '/v1/course/caddie-assignments': '/v1/erp/extensions/golf-course/caddie-assignments',
    '/v1/course/caddie-recommendations': '/v1/erp/extensions/golf-course/caddie-recommendations',
    '/v1/course/caddie-availabilities': '/v1/erp/extensions/golf-course/caddie-availabilities',
    '/v1/course/caddie-attendance-snapshot': '/v1/erp/extensions/golf-course/caddie-attendance-snapshot',
    '/v1/course/caddie-supply': '/v1/erp/extensions/golf-course/caddie-supply',
    '/v1/course/caddie-auto-assignments': '/v1/erp/extensions/golf-course/caddie-auto-assignments',
    '/v1/course/caddie-payroll-summary': '/v1/erp/extensions/golf-course/caddie-payroll-summary',
    '/v1/course/caddie-payroll-summary/export.csv':
      '/v1/erp/extensions/golf-course/caddie-payroll-summary/export.csv',
    '/v1/course/caddie-ratings': '/v1/erp/extensions/golf-course/caddie-ratings',
    '/v1/course/reservation-policy': '/v1/erp/extensions/golf-course/reservation-policy',
    '/v1/course/daily-budgets': '/v1/erp/extensions/golf-course/daily-budgets',
    '/v1/course/daily-budgets/achievement':
      '/v1/erp/extensions/golf-course/daily-budgets/achievement',
    '/v1/course/daily-budgets/import': '/v1/erp/extensions/golf-course/daily-budgets/import',
    '/v1/course/monthly-settlement': '/v1/erp/extensions/golf-course/monthly-settlement',
    '/v1/course/monthly-settlement/export.csv':
      '/v1/erp/extensions/golf-course/monthly-settlement/export.csv',
  }
  if (direct[pathname]) return direct[pathname]!

  const patterns: Array<[RegExp, string]> = [
    [/^\/v1\/course\/courses\/([^/]+)$/, '/v1/erp/extensions/golf-course/courses/$1'],
    [
      /^\/v1\/course\/courses\/([^/]+)\/schedule$/,
      '/v1/erp/extensions/golf-course/courses/$1/schedule',
    ],
    [
      /^\/v1\/course\/courses\/([^/]+)\/time-slots\/generate$/,
      '/v1/erp/extensions/golf-course/courses/$1/time-slots/generate',
    ],
    [
      /^\/v1\/course\/reservation-products\/([^/]+)\/slots$/,
      '/v1/erp/extensions/golf-course/reservation-products/$1/slots',
    ],
    [
      /^\/v1\/course\/reservation-products\/([^/]+)$/,
      '/v1/erp/extensions/golf-course/reservation-products/$1',
    ],
    [/^\/v1\/course\/caddie-profiles\/([^/]+)$/, '/v1/erp/extensions/golf-course/caddie-profiles/$1'],
    [
      /^\/v1\/course\/caddie-profiles\/([^/]+)\/courses$/,
      '/v1/erp/extensions/golf-course/caddie-profiles/$1/courses',
    ],
    [
      /^\/v1\/course\/caddie-assignments\/([^/]+)$/,
      '/v1/erp/extensions/golf-course/caddie-assignments/$1',
    ],
    [
      /^\/v1\/course\/caddie-availabilities\/([^/]+)\/([^/]+)$/,
      '/v1/erp/extensions/golf-course/caddie-availabilities/$1/$2',
    ],
  ]
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(pathname)) {
      return pathname.replace(pattern, replacement)
    }
  }
  return pathname
}


/**
 * Confirmed shifts, as CourseBoard's own table would hold them.
 *
 * Unlike everything else in this file these are not Field fixtures: the
 * placement of a caddie onto a course is CourseBoard's data (ADR-0005). They
 * live here so the shift board and the balance board can be worked on without
 * a database behind the dev server.
 */
type MockShift = {
  caddieProfileId: string
  date: string
  golfCourseId: string | null
  isWorking: boolean
  span: string
  roundsCapacity: number
  origin: string
  note: string | null
  updatedBy: string | null
  updatedAt: string | null
}

const mockShifts: MockShift[] = loadMockWrites<MockShift[]>('caddieShifts',
  mockCaddies.flatMap((caddie, index) => {
    const month = MOCK_FIXTURE_DATE.slice(0, 7)
    const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
    return datesBetween(`${month}-01`, `${month}-${last}`).map((date, day) => {
      // Stagger two days off per week across each course's team.
      const isWorking = caddie.active && (day + Math.floor(index / mockCourses.length)) % 7 < 5
      return { caddieProfileId: caddie.id, date,
        golfCourseId: isWorking ? mainCourseOf(caddie.id) : null, isWorking,
        span: 'full_day', roundsCapacity: isWorking ? caddie.maxRoundsPerDay : 0,
        origin: 'generated', note: null, updatedBy: null, updatedAt: NOW }
    })
  }),
)

/** Each team covers one start course and can support the same club. */
function mockMemberships(profileId: string) {
  const index = Math.max(0, mockCaddies.findIndex(caddie => caddie.id === profileId))
  const main = mockCourses[index % mockCourses.length]!
  const club = main.name.split(' ')[0]
  return mockCourses.filter(course => course.name.split(' ')[0] === club).map(course => ({
    id: `membership_${profileId}_${course.id}`, caddieProfileId: profileId,
    golfCourseId: course.id, isPrimary: course.id === main.id,
  }))
}

function mainCourseOf(profileId: string): string | null {
  return mockMemberships(profileId).find(entry => entry.isPrimary)?.golfCourseId ?? null
}

// Seed existing round assignments against the same shifts the operator sees.
// User-saved allocations are left intact on subsequent reloads.
if (!loadMockWrites<unknown>('caddieAssignments', null)) {
  const assignedToday = new Map<string, Array<{ start: number; end: number }>>()
  const seeded = [...mockAssignments].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
  mockAssignments.splice(0)
  for (const assignment of seeded) {
    const round = mockTeeReservations.find(item => item.id === assignment.reservationId)
    if (!round || !round.teeTime.startsWith(MOCK_FIXTURE_DATE.slice(0, 7))) continue
    const start = Date.parse(round.teeTime)
    const end = start + round.durationMinutes * 60_000
    const date = round.teeTime.slice(0, 10)
    const shift = mockShifts.find(shift => {
      if (shift.date !== date || !shift.isWorking || shift.golfCourseId !== round.golfCourseId) return false
      const occupied = assignedToday.get(`${shift.caddieProfileId}:${date}`) ?? []
      return occupied.length < shift.roundsCapacity && occupied.every(item => item.end <= start || item.start >= end)
    })
    if (!shift) continue
    const key = `${shift.caddieProfileId}:${date}`
    assignedToday.set(key, [...(assignedToday.get(key) ?? []), { start, end }])
    mockAssignments.push({ ...assignment, caddieProfileId: shift.caddieProfileId })
  }
}

function shiftKey(caddieProfileId: string, date: string) {
  return `${caddieProfileId}:${date}`
}

function storeShift(shift: MockShift) {
  const index = mockShifts.findIndex(
    entry => shiftKey(entry.caddieProfileId, entry.date) === shiftKey(shift.caddieProfileId, shift.date),
  )
  if (index < 0) mockShifts.push(shift)
  else mockShifts[index] = shift
  // Confirmed shifts outlive a reload, like the desk marks do: a month planned
  // in one screen has to still be there when the balance board is opened.
  saveMockWrites('caddieShifts', mockShifts)
}

/** The statutory ceiling the API clamps to. */
const MOCK_STATUTORY_MAX_CONSECUTIVE_WORK_DAYS = 6
const MOCK_MAX_ROUNDS_CEILING = 2

const MOCK_WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/** The club's shift-planning rules, as the API would hold them. */
type MockShiftRules = {
  avoidedRestWeekdays: string[]
  maxConsecutiveWorkDays: number
  maxRoundsPerDay: number
  minRestDaysPerMonth: number
  unfiledRequest: string
}

const mockShiftRules: MockShiftRules = loadMockWrites<MockShiftRules>('shiftRules', {
  avoidedRestWeekdays: ['sat', 'sun'],
  maxConsecutiveWorkDays: MOCK_STATUTORY_MAX_CONSECUTIVE_WORK_DAYS,
  maxRoundsPerDay: MOCK_MAX_ROUNDS_CEILING,
  minRestDaysPerMonth: 0,
  unfiledRequest: 'working',
})

function mockShiftRulesDto() {
  return {
    ...mockShiftRules,
    avoidedRestWeekdays: [...mockShiftRules.avoidedRestWeekdays],
    statutoryMaxConsecutiveWorkDays: MOCK_STATUTORY_MAX_CONSECUTIVE_WORK_DAYS,
    maxRoundsCeiling: MOCK_MAX_ROUNDS_CEILING,
  }
}

function weekdayKeyOf(date: string): string {
  return MOCK_WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'mon'
}

/**
 * The same rules the API applies: at most six working days in a row, with the
 * rest day chosen from the window rather than always taken at the deadline —
 * protected weekdays first, then whichever day fewest colleagues are already
 * off, then the latest such day.
 */
function planMockMonth(yearMonth: string, persist = true) {
  const shifts: MockShift[] = []
  const [year, month] = yearMonth.split('-').map(Number)
  if (!year || !month) {
    return {
      daysWritten: 0,
      pinnedKept: 0,
      statutoryRestDays: 0,
      unplaced: [] as string[],
      overworked: [] as string[],
      shifts,
    }
  }
  const first = `${yearMonth}-01`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const last = `${yearMonth}-${String(lastDay).padStart(2, '0')}`
  const days = datesBetween(first, last)
  const filed = resolveGet(
    `/v1/erp/extensions/golf-course/caddie-availabilities?from=${first}&to=${last}`,
  ) as { items: Array<{ caddieProfileId: string; date: string; status: string; twoRoundRequest?: boolean }> } | null
  const requests = new Map<string, { status: string; twoRoundRequest: boolean }>()
  for (const entry of filed?.items ?? []) {
    requests.set(shiftKey(entry.caddieProfileId, entry.date), {
      status: entry.status,
      twoRoundRequest: Boolean(entry.twoRoundRequest),
    })
  }

  let daysWritten = 0
  let pinnedKept = 0
  let statutoryRestDays = 0
  const unplaced = new Set<string>()
  const overworked = new Set<string>()
  const restingByDate = new Map<string, number>()

  for (const caddie of mockCaddies) {
    const main = mainCourseOf(caddie.id)
    const pinnedFor = (date: string) => mockShifts.find(
      entry => shiftKey(entry.caddieProfileId, entry.date) === shiftKey(caddie.id, date)
        && entry.origin === 'pinned',
    )
    const alreadyOff = (date: string) => {
      const pinned = pinnedFor(date)
      if (pinned) return !pinned.isWorking
      const filed = requests.get(shiftKey(caddie.id, date))
      if (filed) return filed.status === 'unavailable'
      return mockShiftRules.unfiledRequest === 'off'
    }

    // Days worked before the 1st, so a run crossing the month boundary is not
    // forgiven by the calendar.
    let carried = 0
    for (let back = 1; back <= mockShiftRules.maxConsecutiveWorkDays; back += 1) {
      const day = new Date(`${first}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() - back)
      const earlier = mockShifts.find(
        entry => shiftKey(entry.caddieProfileId, entry.date)
          === shiftKey(caddie.id, day.toISOString().slice(0, 10)),
      )
      if (!earlier?.isWorking) break
      carried += 1
    }

    // Pick this caddie's rest days first, then write the month against them.
    const chosenRest = new Set<string>()
    let worked = carried
    let index = 0
    while (index < days.length) {
      const lastOfWindow = index + Math.max(0, mockShiftRules.maxConsecutiveWorkDays - worked)
      if (lastOfWindow >= days.length) break
      const window = days.slice(index, lastOfWindow + 1)
      const filedOffset = window.findIndex(alreadyOff)
      if (filedOffset >= 0) {
        const rest = window[filedOffset]!
        restingByDate.set(rest, (restingByDate.get(rest) ?? 0) + 1)
        index += filedOffset + 1
        worked = 0
        continue
      }
      const choice = window
        .filter(date => !pinnedFor(date)?.isWorking)
        .sort((left, right) => {
          const protectedDay = (date: string) =>
            (mockShiftRules.avoidedRestWeekdays.includes(weekdayKeyOf(date)) ? 1 : 0)
          return protectedDay(left) - protectedDay(right)
            || (restingByDate.get(left) ?? 0) - (restingByDate.get(right) ?? 0)
            || right.localeCompare(left)
        })[0]
      if (!choice) {
        overworked.add(caddie.displayName)
        worked += window.length
        index = lastOfWindow + 1
        continue
      }
      chosenRest.add(choice)
      restingByDate.set(choice, (restingByDate.get(choice) ?? 0) + 1)
      index += window.indexOf(choice) + 1
      worked = 0
    }

    // Top up to the rest days the work rules promise, as the API does.
    let restSoFar = days.filter(date => alreadyOff(date) || chosenRest.has(date)).length
    while (restSoFar < mockShiftRules.minRestDaysPerMonth) {
      const pick = days
        .filter(date => !chosenRest.has(date) && !alreadyOff(date) && !pinnedFor(date)?.isWorking)
        .sort((left, right) => {
          const protectedDay = (date: string) =>
            (mockShiftRules.avoidedRestWeekdays.includes(weekdayKeyOf(date)) ? 1 : 0)
          return protectedDay(left) - protectedDay(right)
            || (restingByDate.get(left) ?? 0) - (restingByDate.get(right) ?? 0)
            || left.localeCompare(right)
        })[0]
      if (!pick) break
      chosenRest.add(pick)
      restingByDate.set(pick, (restingByDate.get(pick) ?? 0) + 1)
      restSoFar += 1
    }

    for (const date of days) {
      const pinned = pinnedFor(date)
      if (pinned) {
        pinnedKept += 1
        daysWritten += 1
        continue
      }
      const request = requests.get(shiftKey(caddie.id, date))
      const status = request?.status
        ?? (mockShiftRules.unfiledRequest === 'off' ? 'unavailable' : 'available')
      const restDue = chosenRest.has(date)
      const off = status === 'unavailable' || restDue
      if (restDue && status !== 'unavailable') statutoryRestDays += 1
      const span = status === 'morning_only'
        ? 'morning'
        : status === 'afternoon_only'
          ? 'afternoon'
          : 'full_day'
      const twoRounds = span === 'full_day'
        && status !== 'light_duty'
        && Boolean(caddie.canTwoRounds)
        && Boolean(request?.twoRoundRequest)
        && mockShiftRules.maxRoundsPerDay >= 2
      const shift: MockShift = {
        caddieProfileId: caddie.id,
        date,
        golfCourseId: off ? null : main,
        isWorking: !off,
        span: off ? 'full_day' : span,
        roundsCapacity: off ? 0 : twoRounds ? 2 : 1,
        origin: 'generated',
        note: null,
        updatedBy: null,
        updatedAt: null,
      }
      shifts.push(shift)
      if (persist) storeShift(shift)
      if (!off && !main) unplaced.add(caddie.displayName)
      daysWritten += 1
    }
  }
  return {
    daysWritten,
    pinnedKept,
    statutoryRestDays,
    unplaced: [...unplaced],
    overworked: [...overworked],
    shifts,
  }
}

function caddieAttachedByCourse(date: string): Map<string, number> {
  const demand = new Map<string, number>()
  for (const reservation of mockTeeReservations) {
    if (!reservation.teeTime.startsWith(date)) continue
    if (reservation.playType !== 'caddie') continue
    if (reservation.status === 'cancelled') continue
    demand.set(reservation.golfCourseId, (demand.get(reservation.golfCourseId) ?? 0) + 1)
  }
  return demand
}

/** The canonical status the CourseBoard API adds without changing raw status. */
function mockAssignmentCanonicalStatus(status: unknown): string {
  const normalized = String(status ?? '').trim().toLowerCase()
  if (normalized === 'assigned'
    || normalized === 'in_progress'
    || normalized === 'completed') {
    return normalized
  }
  if (normalized === 'cancelled' || normalized === 'canceled') return 'cancelled'
  return 'other'
}

/**
 * The real supply endpoint owns the assignment join. These are fixed response
 * examples only: one ordinary course and one course with an unbacked
 * assignment, so the development screen exercises both additive contracts
 * without copying the backend's aggregation algorithm here.
 */
const mockSupplyAdditiveExamples: Record<string, {
  assignedGroups: number
  backedAssignedGroups: number
  unbackedAssignedGroups: number
  capacityExceededAssignedGroups: number
  courseMismatchAssignedGroups: number
}> = {
  course_east: {
    assignedGroups: 0,
    backedAssignedGroups: 0,
    unbackedAssignedGroups: 0,
    capacityExceededAssignedGroups: 0,
    courseMismatchAssignedGroups: 0,
  },
  course_west: {
    assignedGroups: 1,
    backedAssignedGroups: 0,
    unbackedAssignedGroups: 1,
    capacityExceededAssignedGroups: 0,
    courseMismatchAssignedGroups: 0,
  },
  course_hill: {
    assignedGroups: 2,
    backedAssignedGroups: 1,
    unbackedAssignedGroups: 0,
    capacityExceededAssignedGroups: 1,
    courseMismatchAssignedGroups: 1,
  },
}

function mockCourseSupply(date: string) {
  const working = mockShifts.filter(shift => shift.date === date && shift.isWorking)
  const demand = caddieAttachedByCourse(date)
  return {
    date,
    courses: mockCourses.filter(course => course.isActive).map(course => {
      const placed = working.filter(shift => shift.golfCourseId === course.id)
      const roundsCapacity = placed.reduce((total, shift) => total + shift.roundsCapacity, 0)
      const caddieAttachedGroups = demand.get(course.id) ?? 0
      const additive = mockSupplyAdditiveExamples[course.id] ?? {
        assignedGroups: 0,
        backedAssignedGroups: 0,
        unbackedAssignedGroups: 0,
        capacityExceededAssignedGroups: 0,
        courseMismatchAssignedGroups: 0,
      }
      return {
        golfCourseId: course.id,
        courseName: course.name,
        workingCaddies: placed.length,
        roundsCapacity,
        caddieAttachedGroups,
        movableCaddies: placed.filter(shift => shift.origin !== 'pinned').length,
        shortfall: roundsCapacity - caddieAttachedGroups,
        ...additive,
        effectiveRoundsCapacity: roundsCapacity,
        effectiveCaddieAttachedGroups: caddieAttachedGroups,
        effectiveShortfall: roundsCapacity - caddieAttachedGroups,
      }
    }),
    unplacedCaddies: working.filter(shift => shift.golfCourseId === null).length,
  }
}

function mockReinforcements(date: string, courseId: string) {
  return mockShifts
    .filter(shift => shift.date === date && shift.isWorking)
    .filter(shift => shift.origin !== 'pinned')
    .filter(shift => shift.golfCourseId !== courseId)
    .filter(shift => mockMemberships(shift.caddieProfileId)
      .some(entry => entry.golfCourseId === courseId))
    .map(shift => ({
      caddieProfileId: shift.caddieProfileId,
      displayName: mockCaddies.find(caddie => caddie.id === shift.caddieProfileId)?.displayName
        ?? shift.caddieProfileId,
      fromGolfCourseId: shift.golfCourseId,
      roundsCapacity: shift.roundsCapacity,
      span: shift.span,
      returnsHome: mainCourseOf(shift.caddieProfileId) === courseId,
    }))
    .sort((left, right) => {
      const cost = (entry: typeof left) =>
        entry.fromGolfCourseId === null ? 0 : entry.returnsHome ? 1 : 2
      return cost(left) - cost(right) || left.caddieProfileId.localeCompare(right.caddieProfileId)
    })
}

function resolveGet(path: string): Json | null | undefined {
  const rawPathname = pathnameOf(path)
  const pathname = normalizeMockPath(rawPathname)
  const url = new URL(path, 'http://mock.local')

  if (rawPathname === '/v1/course/tenant-timezone') return { timezone: 'Asia/Tokyo' }

  if (pathname === '/v1/erp/extensions/status') return extensionStatus()

  if (pathname === '/v1/course/booking-horizon') {
    return mockHorizonResponse()
  }

  // CourseBoard wraps Field's policy so an unset one is `null`, not a 404.
  if (rawPathname === '/v1/course/reservation-policy') {
    return { policy: { ...mockReservationPolicy, tenantId: TENANT_ID() || 'courseboard_id' } }
  }

  if (pathname === '/v1/course/customers') {
    const search: MockCustomerSearch = {
      name: url.searchParams.get('name')?.trim() || null,
      phone: url.searchParams.get('phone')?.trim() || null,
      email: url.searchParams.get('email')?.trim() || null,
    }
    const limit = Number(url.searchParams.get('limit')) || 20
    const offset = Number(url.searchParams.get('offset')) || 0
    // Nothing typed is the ledger listing the screen opens with, newest first
    // — the same shape the server answers, so the empty state is exercised
    // here rather than only against Field. `total` is the whole match, as
    // Field counts it, so the pager is exercised too.
    const matched = !search.name && !search.phone && !search.email
      ? [...mockCustomers].reverse()
      : mockCustomers.filter(customer => mockCustomerMatches(customer, search))
    return {
      items: matched.slice(offset, offset + limit),
      total: matched.length,
    }
  }

  if (pathname === '/v1/course/reservation-cancellations') {
    const from = url.searchParams.get('from')
    const to = url.searchParams.get('to')
    const feeStates = url.searchParams.get('feeStates')?.split(',').filter(Boolean) ?? []
    const reasons = url.searchParams.get('reasons')?.split(',').filter(Boolean) ?? []
    const feeExpectedOnly = url.searchParams.get('feeExpectedOnly') === 'true'
    const limit = Number(url.searchParams.get('limit')) || 20
    const offset = Number(url.searchParams.get('offset')) || 0
    const matched = mockReservationCancellations()
      .map(row => ({ ...row, ...mockCancellationFeeDecisions.get(String(row.reservationId)) }))
      .filter(row => {
        const playedOn = String(row.playedOn ?? '')
        if (from && playedOn < from) return false
        if (to && playedOn > to) return false
        if (feeStates.length > 0 && !feeStates.includes(String(row.feeState))) return false
        if (reasons.length > 0 && !reasons.includes(String(row.reason))) return false
        if (feeExpectedOnly && row.feeExpected !== true) return false
        return true
      })
      .sort((left, right) => String(right.playedOn).localeCompare(String(left.playedOn)))
    return { items: matched.slice(offset, offset + limit), total: matched.length }
  }

  if (pathname === '/v1/course/customer-reception-fields') {
    return items(cloneMockReceptionFields())
  }

  const receptionOcrJobMatch = pathname.match(
    /^\/v1\/course\/customers\/reception-draft\/jobs\/([^/]+)$/,
  )
  if (receptionOcrJobMatch) {
    const job = mockReceptionOcrJobs.get(decodeURIComponent(receptionOcrJobMatch[1] ?? ''))
    return job ? mockReceptionOcrJobResponse(job) : null
  }

  if (pathname === '/v1/course/customer-consent-items') {
    const includeInactive = url.searchParams.get('includeInactive') === 'true'
    return items(cloneMockReceptionConsentItems().filter(item =>
      includeInactive || item.active,
    ))
  }

  if (pathname === '/v1/course/membership-plans') {
    const includeInactive = url.searchParams.get('includeInactive') === 'true'
    return items(mockMembershipPlans.filter(plan => includeInactive || plan.active === true))
  }

  if (pathname === '/v1/course/customer-grade-rules') {
    return items(mockGradeRules)
  }

  if (pathname === '/v1/course/membership-play-windows') {
    return items([
      // 平日会員: Monday to Friday, mornings only.
      { planId: 'plan_weekday', days: [true, true, true, true, true, false, false], from: '06:00', to: '12:00' },
    ])
  }

  if (pathname === '/v1/course/caddie-survey') {
    return { state: 'notCreated', caddieCount: mockCaddies.filter(profile => profile.active).length, form: null }
  }

  if (pathname === '/v1/course/membership-discounts') {
    return items([
      { planId: 'plan_full', kind: 'yen', value: 5000 },
      { planId: 'plan_weekday', kind: 'percent', value: 20 },
    ])
  }

  const customerVisitsMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)\/visits$/)
  if (customerVisitsMatch) {
    return mockVisitHistory(decodeURIComponent(customerVisitsMatch[1] ?? ''))
  }

  const customerMembershipMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)\/membership$/)
  if (customerMembershipMatch) {
    return mockMembershipOf(decodeURIComponent(customerMembershipMatch[1] ?? ''))
  }

  const customerMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)$/)
  if (customerMatch) {
    const customerId = decodeURIComponent(customerMatch[1] ?? '')
    // `null` rather than `undefined`: an id nobody holds is a missing customer,
    // not a path this mock forgot to cover.
    return mockCustomers.find(customer => customer.id === customerId) ?? null
  }

  if (rawPathname === '/v1/course/extension-status') {
    const status = extensionStatus() as { items: Array<Record<string, unknown>> }
    return status.items.find(item => item.extensionKey === 'golf_course') ?? null
  }

  if (
    rawPathname === '/v1/course/config'
    || pathname === `/v1/erp/extensions/golf_course/config`
    || pathname === '/v1/erp/extensions/golf-course/config'
  ) {
    return {
      extensionKey: 'golf_course',
      configVersion: 1,
      configJson: { defaultCurrency: 'JPY', timezone: 'Asia/Tokyo' },
      validation: { valid: true, errors: [] },
      updatedAt: NOW,
    }
  }

  if (rawPathname === '/v1/course/reservation-report-entries') {
    const from = url.searchParams.get('from') ?? ''
    const to = url.searchParams.get('to') ?? ''
    return items(mockReservationReportEntries
      .filter(entry => (!from || entry.date >= from) && (!to || entry.date <= to))
      .map(entry => ({ ...entry })))
  }

  if (pathname === '/v1/erp/extensions/golf-course/courses') {
    return items(mockCourses.map(course => ({ ...course })))
  }

  if (pathname === '/v1/erp/extensions/golf-course/resources') {
    return items(mockCourses.map(course => ({
      id: `resource_${course.id}`,
      name: course.name,
      reservationResourceId: mockReservationResourceId(course.id),
      golfCourseId: course.id,
      resourceKind: 'course',
      active: course.isActive,
    })))
  }

  if (pathname === '/v1/erp/extensions/golf-course/reservation-products') {
    return items(mockProducts.map(product => ({
      ...product,
      // The API always answers with the array and adds the scalar only for a
      // plan on one course, so the fixtures have to read back the same way.
      golfCourseIds: productCourseIds(product),
      tenantId: TENANT_ID() || product.tenantId,
    })))
  }

  const slotsMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/reservation-products\/([^/]+)\/slots$/,
  )
  if (slotsMatch) {
    const serviceId = decodeURIComponent(slotsMatch[1] ?? '')
    return items(mockSlotsByService[serviceId] ?? [])
  }

  const scheduleMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/courses\/([^/]+)\/schedule$/,
  )
  if (scheduleMatch) {
    const courseId = decodeURIComponent(scheduleMatch[1] ?? '')
    return items(mockSchedulesByCourse[courseId] ?? [])
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-profiles') {
    // course-api answers the roster with the HRM staff index alongside the
    // profiles, which is what the create dialog suggests existing people from.
    return {
      ...items(mockCaddies.map(profile => ({ ...profile }))),
      staff: mockStaff.map(member => ({ ...member })),
    }
  }

  // CourseBoard course-api tee-sheet (not Field golf-course extension).
  if (rawPathname === '/v1/course/caddie-shifts') {
    const from = url.searchParams.get('from') ?? TODAY
    const to = url.searchParams.get('to') ?? from
    return items(
      mockShifts
        .filter(shift => shift.date >= from && shift.date <= to)
        .sort((left, right) => left.date.localeCompare(right.date)
          || left.caddieProfileId.localeCompare(right.caddieProfileId)),
    )
  }

  if (rawPathname === '/v1/course/caddie-shift-rules') {
    return mockShiftRulesDto()
  }

  if (rawPathname === '/v1/course/caddie-course-supply') {
    return mockCourseSupply(url.searchParams.get('date') ?? TODAY)
  }

  if (rawPathname === '/v1/course/caddie-reinforcements') {
    return items(mockReinforcements(
      url.searchParams.get('date') ?? TODAY,
      url.searchParams.get('golfCourseId') ?? '',
    ))
  }

  if (rawPathname === '/v1/course/tee-sheet') {
    const date = url.searchParams.get('date') ?? TODAY
    // The API answers a range when asked, for staffing planned days ahead.
    const to = url.searchParams.get('to')
    const lastDay = to && to > date ? to : date
    const courseId = url.searchParams.get('golfCourseId')
    const filtered = mockTeeReservations.filter(item => {
      const day = item.teeTime.slice(0, 10)
      if (day < date || day > lastDay) return false
      if (courseId && item.golfCourseId !== courseId) return false
      return true
    })
    return {
      date,
      timezone: 'Asia/Tokyo',
      dayStart: `${date}T06:00:00+09:00`,
      dayEnd: `${date}T18:00:00+09:00`,
      items: filtered.map(withStoredParty),
    }
  }

  // CourseBoard start ledger. Built from the same fixtures as the tee sheet so
  // the two boards never disagree about the day, with the slot grid derived
  // from each course's opening hours and interval — the same fallback the API
  // uses when Field has generated no inventory.
  if (rawPathname === '/v1/course/tee-ledger') {
    const date = url.searchParams.get('date') ?? TODAY
    // Empty means every course, matching the API: a board with no columns
    // answers nothing.
    const courseIds = (url.searchParams.get('golfCourseIds') ?? url.searchParams.get('golfCourseId') ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean)
    const columns = [...mockCourses]
      .sort((left, right) => {
        const a = mockCourseOrder.indexOf(left.id)
        const b = mockCourseOrder.indexOf(right.id)
        if (a !== -1 && b !== -1) return a - b
        if (a !== -1) return -1
        if (b !== -1) return 1
        return left.name.localeCompare(right.name)
      })
      .filter(course => courseIds.length === 0 || courseIds.includes(course.id))
      .map(course => {
        const bookings = mockTeeReservations.filter(
          item => item.teeTime.startsWith(date) && item.golfCourseId === course.id,
        )
        const byTime = new Map<string, Array<Omit<MockTeeReservation, 'prepaymentPolicy'>>>()
        for (const time of mockSlotTimes(course)) byTime.set(time, [])
        for (const booking of bookings) {
          const time = booking.teeTime.slice(11, 16)
          if (!byTime.has(time)) byTime.set(time, [])
          byTime.get(time)!.push(withStoredParty(booking))
        }
        const slots = [...byTime.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([teeTime, slotItems]) => {
            const mark = mockSlotMarks.find(
              entry =>
                entry.golfCourseId === course.id
                && entry.date === date
                && entry.teeTime === teeTime,
            )
            const capacity = MOCK_SLOT_CAPACITY
            const available = Math.max(capacity - slotItems.length, 0)
            return {
              teeTime,
              capacity,
              availableGroups: available,
              bookedGroups: slotItems.length,
              playerCount: slotItems.reduce((sum, item) => sum + item.partySize, 0),
              isActive: true,
              isSellable: available > 0 && mark?.kind !== 'closed',
              ...(mark ? { mark: { ...mark } } : {}),
              items: slotItems,
            }
          })
        const groupCount = bookings.length
        const selfGroupCount = bookings.filter(item => item.playType === 'self').length
        return {
          golfCourseId: course.id,
          courseName: course.name,
          resourceId: mockReservationResourceId(course.id),
          startIntervalMinutes: course.startIntervalMinutes,
          gridSource: 'inventory',
          groupCount,
          playerCount: bookings.reduce((sum, item) => sum + item.partySize, 0),
          selfGroupCount,
          caddieGroupCount: groupCount - selfGroupCount,
          openSlotCount: slots.filter(slot => slot.isSellable).length,
          slots,
        }
      })
    return { date, timezone: 'Asia/Tokyo', columns }
  }

  if (rawPathname === '/v1/course/course-order') {
    return { golfCourseIds: [...mockCourseOrder] }
  }

  if (rawPathname === '/v1/course/slot-overrides') {
    const date = url.searchParams.get('date') ?? TODAY
    return items(mockSlotMarks.filter(mark => mark.date === date).map(mark => ({ ...mark })))
  }

  const deadlineGetMatch = rawPathname.match(
    /^\/v1\/course\/caddie-availability-deadlines\/([^/]+)$/,
  )
  if (deadlineGetMatch) {
    const yearMonth = deadlineGetMatch[1]
    // The real API can return no deadline, but the generic mock resolver uses
    // null to mean a missing resource. Give every demo month a harmless local
    // default so the shift board stays browsable without a false 404 notice.
    const deadlineDate = mockAvailabilityDeadlines[yearMonth] ?? `${yearMonth}-20`
    return { yearMonth, deadlineDate }
  }

  const submissionsMatch = rawPathname.match(
    /^\/v1\/course\/caddie-availability-submissions\/([^/]+)$/,
  )
  if (submissionsMatch) {
    // The fixture generates some availability row for every caddie in almost
    // every month; picking a fixed one to omit keeps the "who hasn't filed"
    // notice demonstrable without depending on that generator's spread.
    return items((submissionsMatch[1] === MOCK_FIXTURE_DATE.slice(0, 7) ? [] : mockCaddies.slice(0, 1)).map(profile => ({
      caddieProfileId: profile.id,
      displayName: profile.displayName,
    })))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-assignments') {
    return items(mockAssignments.map(item => ({
      ...item,
      canonicalStatus: mockAssignmentCanonicalStatus(item.status),
    })))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-recommendations') {
    return items([
      {
        caddieProfileId: 'caddie_aya',
        displayName: '佐藤 彩',
        skillLevel: 'veteran',
        ratingAverage: 4.8,
        ratingCount: 42,
        roundsAssigned: 1,
        remainingRounds: 1,
        attendanceStatus: 'working',
        shiftPlacementStatus: 'unconfirmed',
        recommendationScore: 161,
        recommendedRole: 'primary',
        pairingDisplayName: null,
        rationale: ['on_duty', 'veteran_for_foursome'],
      },
    ])
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-availabilities') {
    const from = url.searchParams.get('from')
    const to = url.searchParams.get('to')
    const caddieProfileId = url.searchParams.get('caddieProfileId')
    // Range queries feed the shift board: deterministic days off per caddie so
    // the month view has some texture without Math.random().
    if (from && to) {
      const statuses = ['unavailable', 'morning_only', 'afternoon_only', 'light_duty'] as const
      const results: Array<Record<string, unknown>> = []
      for (const date of datesBetween(from, to)) {
        const day = Number(date.slice(8, 10))
        mockCaddies.forEach((profile, index) => {
          const confirmed = mockShifts.find(shift => shift.caddieProfileId === profile.id && shift.date === date)
          if (confirmed) {
            results.push({ id: `avail_${profile.id}_${date}`, caddieProfileId: profile.id, date,
              status: confirmed.isWorking ? 'available' : 'unavailable',
              twoRoundRequest: confirmed.roundsCapacity === 2, healthNote: null, updatedAt: NOW })
            return
          }
          // Two marked days per caddie per week, staggered by roster position.
          const marked = (day + index) % 7 === 0 || (day + index * 3) % 11 === 0
          // Everyone else filed nothing, except a third of the two-round
          // caddies who asked for the pair — the day boards mark those, and a
          // single day queried on its own would otherwise come back empty.
          const asksForTwo = !marked && profile.canTwoRounds && (day + index) % 3 === 0
          if (!marked && !asksForTwo) return
          results.push({
            id: `avail_${profile.id}_${date}`,
            caddieProfileId: profile.id,
            date,
            status: marked ? statuses[(day + index) % statuses.length] : 'available',
            twoRoundRequest: marked ? Boolean(profile.canTwoRounds) : true,
            healthNote: null,
            updatedAt: NOW,
          })
        })
      }
      return items(withAvailabilityWrites(results, datesBetween(from, to), caddieProfileId))
    }
    const date = url.searchParams.get('date') ?? TODAY
    return items(withAvailabilityWrites(
      mockCaddies.map(profile => ({
        id: `avail_${profile.id}_${date}`,
        caddieProfileId: profile.id,
        date,
        status: 'available',
        twoRoundRequest: Boolean(profile.canTwoRounds),
        healthNote: null,
        updatedAt: NOW,
      })),
      [date],
      caddieProfileId,
    ))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-attendance-snapshot') {
    const date = url.searchParams.get('date') ?? TODAY
    // Whoever has a round that day has come in, plus a few on standby. Naming
    // three by hand left a forty-strong club looking almost entirely absent.
    const onTheBoard = new Set(
      mockAssignments
        .filter(item => item.scheduledAt.startsWith(date) && item.status !== 'cancelled')
        .map(item => item.caddieProfileId),
    )
    const working = new Set([
      ...onTheBoard,
      ...['caddie_aya', 'caddie_ken', 'caddie_yuki'],
    ])
    const assignmentCounts = mockAssignments.reduce<Record<string, number>>((acc, item) => {
      if (!item.scheduledAt.startsWith(date)) return acc
      acc[item.caddieProfileId] = (acc[item.caddieProfileId] ?? 0) + 1
      return acc
    }, {})
    return {
      date,
      items: mockCaddies.map(profile => ({
        caddieProfileId: profile.id,
        displayName: profile.displayName,
        staffId: profile.staffId,
        attendanceStatus: working.has(profile.id) ? 'working' : 'not_clocked',
        todayAssignments: assignmentCounts[profile.id] ?? 0,
        roundsWithoutClockInToday: 0,
      })),
    }
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-supply') {
    const date = url.searchParams.get('date') ?? TODAY
    const safetyBuffer = Number(url.searchParams.get('safetyBuffer') ?? 1)
    // Derived from the roster and the day's board rather than fixed: with a
    // club-sized roster the old constants said eight groups next to a sheet
    // holding forty.
    const available = mockCaddies.filter(caddie => caddie.employmentStatus === 'active')
    const twoRoundCapable = available.filter(caddie => caddie.canTwoRounds)
    const caddieSupply = available.length + twoRoundCapable.length
    const currentCaddieAttached = mockTeeReservations.filter(
      item => item.teeTime.startsWith(date) && item.playType === 'caddie',
    ).length
    const caddieAttachedCap = Math.max(caddieSupply - safetyBuffer, 0)
    return {
      date,
      availableCaddies: available.length,
      twoRoundCapable: twoRoundCapable.length,
      caddieSupply,
      morningCapacity: available.length,
      afternoonCapacity: twoRoundCapable.length,
      safetyBuffer,
      caddieAttachedCap,
      currentCaddieAttached,
      remaining: caddieAttachedCap - currentCaddieAttached,
    }
  }

  if (pathname === '/v1/course/caddie-rank-fees/history') return { items: [...mockRankFeeChanges].reverse() }
  if (pathname === '/v1/course/caddie-rank-fees') return mockRankFees

  if (pathname === '/v1/course/caddie-fee-alignment') return mockFeeAlignmentPreview()

  if (pathname === '/v1/course/pricing-settings') return { ...mockPricingSettings }

  if (pathname === '/v1/course/player-tag-options') return { items: [...mockPlayerTagOptions] }

  if (pathname === '/v1/course/caddie-duties') return { items: [...mockCaddieDuties] }

  if (rawPathname === '/v1/course/caddie-duty-assignments') {
    const from = url.searchParams.get('from') ?? TODAY
    const to = url.searchParams.get('to') ?? from
    return items(
      mockCaddieDutyAssignments
        .filter(duty => duty.date >= from && duty.date <= to)
        .sort((left, right) => left.date.localeCompare(right.date)
          || dutyMinutes(left.startTime) - dutyMinutes(right.startTime)
          || left.caddieProfileId.localeCompare(right.caddieProfileId)),
    )
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-payroll-summary') {
    const yearMonth = url.searchParams.get('yearMonth') ?? TODAY.slice(0, 7)
    const [year, month] = yearMonth.split('-').map(Number)
    return {
      period: {
        yearMonth,
        startDate: `${yearMonth}-01`,
        endDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
      },
      items: mockCaddies.map(profile => payrollRow(profile)),
    }
  }

  const membershipMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/caddie-profiles\/([^/]+)\/courses$/,
  )
  if (membershipMatch) {
    const profileId = decodeURIComponent(membershipMatch[1] ?? '')
    return items(mockMemberships(profileId))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-ratings') {
    const profileId = url.searchParams.get('caddieProfileId')
    return items(profileId
      ? [{
          id: `rating_${profileId}_1`,
          caddieProfileId: profileId,
          score: 5,
          comment: 'デモ評価',
          createdAt: NOW,
        }]
      : [])
  }

  if (pathname === '/v1/erp/staff') return items(mockStaff.map(member => ({ ...member })))

  if (pathname === '/v1/field/iam/users') {
    return {
      users: mockIamMembers.map(member => ({ ...member })),
      customPolicies: mockIamCustomPolicies.map(policy => ({ ...policy })),
    }
  }

  if (pathname === '/v1/erp/extensions/golf-course/reservation-policy') {
    return { ...mockReservationPolicy, tenantId: TENANT_ID() || 'courseboard_id' }
  }

  if (pathname === '/v1/course/weather-observations') {
    const observations = loadMockWrites<Array<{ golfCourseId: string; observedAt: string; weather: string; timezone: string }>>(`weather.${TENANT_ID()}`, [])
    const from = url.searchParams.get('from') ?? TODAY
    const to = url.searchParams.get('to') ?? TODAY
    const course = url.searchParams.get('golfCourseId')
    return items(observations.filter(row => row.observedAt.slice(0, 10) >= from
      && row.observedAt.slice(0, 10) <= to && (!course || row.golfCourseId === course))
      .sort((a, b) => b.observedAt.localeCompare(a.observedAt)))
  }

  if (pathname === '/v1/erp/extensions/golf-course/daily-budgets') {
    return dailyBudgets(
      url.searchParams.get('from') ?? TODAY,
      url.searchParams.get('to') ?? TODAY,
      url.searchParams.get('golfCourseId'),
    )
  }

  if (pathname === '/v1/erp/extensions/golf-course/daily-budgets/achievement') {
    return achievements(
      url.searchParams.get('from') ?? TODAY,
      url.searchParams.get('to') ?? TODAY,
    )
  }

  if (pathname === '/v1/erp/extensions/golf-course/monthly-settlement') {
    return settlementReport(url.searchParams.get('yearMonth') ?? TODAY.slice(0, 7))
  }

  if (pathname === '/v1/field/storefront-profile') return hit({ ...mockStorefrontProfile })
  if (pathname === '/v1/cancellation-fees/templates') {
    const channel = url.searchParams.get('channel')
    if (channel === 'sms') {
      return items([{ id: 'tpl_sms_demo', name: '雨天中止のご案内', subject: '', body: '{company}です。\n雨天中止のキャンセル料 {amount}円のお支払いはこちら\n{url}', isDefault: false }])
    }
    if (channel === 'email') return items([])
    return error(400, 'channel must be email or sms')
  }

  if (pathname === '/v1/cancellation-fees') {
    const status = url.searchParams.get('status')
    const filtered = status
      ? mockInvoices.filter(invoice => invoice.status === status)
      : mockInvoices
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0)
    const requestedLimit = Number(url.searchParams.get('limit') ?? 100)
    const limit = Math.max(1, Math.min(500, Number.isFinite(requestedLimit) ? requestedLimit : 100))
    return items(filtered.slice(offset, offset + limit).map(invoice => cloneMockInvoice({
      ...invoice,
      tenantId: TENANT_ID() || invoice.tenantId,
    })))
  }

  const cancellationFeeMatch = pathname.match(/^\/v1\/cancellation-fees\/([^/]+)$/)
  if (cancellationFeeMatch) {
    const invoiceId = decodeURIComponent(cancellationFeeMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return null
    return cloneMockInvoice({
      ...invoice,
      tenantId: TENANT_ID() || invoice.tenantId,
    })
  }

  if (pathname === '/v1/invoices') {
    const status = url.searchParams.get('status')
    const filtered = status
      ? mockInvoices.filter(invoice => invoice.status === status)
      : mockInvoices
    return items(filtered.map(invoice => cloneMockInvoice({
      ...invoice,
      tenantId: TENANT_ID() || invoice.tenantId,
    })))
  }

  const invoiceMatch = pathname.match(/^\/v1\/invoices\/([^/]+)$/)
  if (invoiceMatch) {
    const invoiceId = decodeURIComponent(invoiceMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return null
    return cloneMockInvoice({
      ...invoice,
      tenantId: TENANT_ID() || invoice.tenantId,
    })
  }

  return undefined
}

function resolveMutation(path: string, init?: RequestInit): MockFieldResult<Json> {
  const pathname = normalizeMockPath(pathnameOf(path))
  const method = methodOf(init)
  const body = parseBody(init) as Record<string, unknown> | undefined

  if (pathname === '/v1/field/storefront-profile' && method === 'PUT') {
    const { logo, ...rest } = (body ?? {}) as Record<string, unknown>
    mockStorefrontProfile = {
      ...mockStorefrontProfile,
      ...rest,
      logo: (logo ?? null) as typeof mockStorefrontProfile.logo,
      updatedAt: new Date().toISOString(),
    }
    return hit({ ...mockStorefrontProfile })
  }

  if (pathname === '/v1/cancellation-fees' && method === 'POST') {
    const allowedKeys = new Set([
      'smsMessage',
      'notificationTemplate',
      'idempotencyKey',
      'billTo',
      'lineItems',
      'dueDate',
      'currency',
      'taxCategory',
      'taxAmount',
      'notes',
      'createPaymentLink',
      'paymentLinkProvider',
      'sendEmail',
      'sendSms',
    ])
    if (!body || Object.keys(body).some(key => !allowedKeys.has(key))) {
      return error(400, 'unsupported cancellation-fee field')
    }
    const idempotencyKey = typeof body.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : ''
    if (!/^[a-z0-9._:-]{1,48}$/.test(idempotencyKey)) {
      return error(400, 'idempotencyKey must contain 1-48 lowercase ASCII characters')
    }
    const rawBillTo = body?.billTo
    const billTo = rawBillTo && typeof rawBillTo === 'object'
      ? rawBillTo as Record<string, unknown>
      : undefined
    if (!billTo || Object.keys(billTo).some(key => !['name', 'phone', 'email'].includes(key))) {
      return error(400, 'billTo must be a recipient snapshot')
    }
    if (body.paymentLinkProvider !== undefined
      && body.paymentLinkProvider !== 'stripe'
      && body.paymentLinkProvider !== 'square') {
      return error(400, 'paymentLinkProvider must be stripe or square')
    }
    const name = typeof billTo?.name === 'string' ? billTo.name.trim() : ''
    const lineItems = Array.isArray(body?.lineItems) ? body.lineItems : []
    if (!name || lineItems.length === 0) return error(400, 'billTo and lineItems are required')
    const translated: RequestInit = {
      ...init,
      body: JSON.stringify({
        ...body,
        billTo: {
          kind: 'unregistered',
          name,
          ...(typeof billTo?.phone === 'string' ? { phone: billTo.phone } : {}),
          ...(typeof billTo?.email === 'string' ? { email: billTo.email } : {}),
        },
        clientName: name,
        clientEmail: typeof billTo?.email === 'string' ? billTo.email : undefined,
        clientPhone: typeof billTo?.phone === 'string' ? billTo.phone : undefined,
      }),
    }
    return resolveMutation('/v1/invoices', translated)
  }

  const cancellationFeeSendMatch = pathname.match(/^\/v1\/cancellation-fees\/([^/]+)\/send$/)
  if (cancellationFeeSendMatch && method === 'POST') {
    if (!body || Object.keys(body).some(key => !['idempotencyKey', 'sendEmail', 'sendSms'].includes(key))) {
      return error(400, 'unsupported cancellation-fee send field')
    }
    const idempotencyKey = typeof body?.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : ''
    if (!/^[a-z0-9._:-]{1,48}$/.test(idempotencyKey)) {
      return error(400, 'idempotencyKey must contain 1-48 lowercase ASCII characters')
    }
    const invoiceId = decodeURIComponent(cancellationFeeSendMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return error(404, 'Mock Field API invoice was not found')
    if (invoice.status === 'Paid') return error(400, 'Paid invoices cannot be resent')
    invoice.paymentLinkUrl = `https://example.com/pay/${invoice.id}`
    invoice.paymentLinkStatus = 'Ready'
    if (body?.sendEmail === true) invoice.emailDeliveryStatus = 'Sent'
    if (body?.sendSms === true) invoice.smsDeliveryStatus = 'Sent'
    invoice.status = 'Sent'
    invoice.sentAt = NOW
    invoice.updatedAt = NOW
    return hit(cloneMockInvoice(invoice))
  }

  const cancellationFeeFulfillMatch = pathname.match(/^\/v1\/cancellation-fees\/([^/]+)\/fulfill$/)
  if (cancellationFeeFulfillMatch && method === 'POST') {
    const invoiceId = decodeURIComponent(cancellationFeeFulfillMatch[1] ?? '')
    return resolveMutation(`/v1/invoices/${encodeURIComponent(invoiceId)}/fulfill`, init)
  }

  const cancellationFeeUpdateMatch = pathname.match(/^\/v1\/cancellation-fees\/([^/]+)$/)
  if (cancellationFeeUpdateMatch && method === 'PATCH') {
    if (!body || Object.keys(body).some(key => !['notes', 'clientEmail'].includes(key))) {
      return error(400, 'only notes and clientEmail can be updated')
    }
    const invoiceId = decodeURIComponent(cancellationFeeUpdateMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return error(404, 'Mock Field API invoice was not found')
    if (invoice.status === 'Paid') return error(409, 'Paid invoices cannot be updated')
    if (typeof body?.notes === 'string') invoice.notes = body.notes
    if (typeof body?.clientEmail === 'string') invoice.clientEmail = body.clientEmail
    invoice.updatedAt = NOW
    return hit(cloneMockInvoice(invoice))
  }

  if (pathname === '/v1/invoices' && method === 'POST') {
    const rawBillTo = body?.billTo
    const billTo = rawBillTo && typeof rawBillTo === 'object'
      ? rawBillTo as Record<string, unknown>
      : undefined
    const unregistered = billTo?.kind === 'unregistered'
    // A recipient who is not in the ledger has no identity to put in the
    // compatibility column; Field stores an empty one for exactly that case.
    const clientId = typeof billTo?.customerId === 'string'
      ? billTo.customerId
      : typeof billTo?.clientId === 'string'
        ? billTo.clientId
        : ''
    const rawLineItems = Array.isArray(body?.lineItems) ? body.lineItems : []
    const lineItems = rawLineItems.flatMap(value => {
      if (value === null || typeof value !== 'object') return []
      const raw = value as Record<string, unknown>
      const description = typeof raw.description === 'string' ? raw.description : ''
      const quantity = typeof raw.quantity === 'number' ? raw.quantity : 1
      const unitPrice = typeof raw.unitPrice === 'number' ? raw.unitPrice : 0
      if (!description || !Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return []
      return [{
        description,
        quantity,
        unitPrice,
        amount: typeof raw.amount === 'number' ? raw.amount : quantity * unitPrice,
      }]
    })
    if ((!clientId && !unregistered) || lineItems.length === 0) {
      return error(400, 'billTo and lineItems are required')
    }
    const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
    if (idempotencyKey) {
      // Field derives the invoice number from the key, so a replayed request
      // returns the invoice already created rather than a second one.
      const replayed = mockInvoices.find(invoice => invoice.invoiceNumber === `INV-${idempotencyKey}`)
      if (replayed) return hit(cloneMockInvoice(replayed))
    }
    // Field fills the name and the number from the snapshot when the caller
    // left them out, so the mock has to as well or the fixture invoice loses
    // the only record of who was billed.
    const snapshotName = unregistered && typeof billTo?.name === 'string' ? billTo.name : null
    const snapshotPhone = unregistered && typeof billTo?.phone === 'string' ? billTo.phone : null
    const snapshotEmail = unregistered && typeof billTo?.email === 'string' ? billTo.email : null

    const sequence = mockInvoiceSequence++
    const sendEmail = body?.sendEmail === true
    const sendSms = body?.sendSms === true
    const subtotalAmount = lineItems.reduce((sum, item) => sum + item.amount, 0)
    const taxAmount = typeof body?.taxAmount === 'number' ? body.taxAmount : 0
    const created: MockInvoice = {
      id: `inv_mock_created_${sequence}`,
      tenantId: TENANT_ID() || 'courseboard_id',
      invoiceNumber: idempotencyKey
        ? `INV-${idempotencyKey}`
        : `CF-2026-${String(sequence).padStart(4, '0')}`,
      clientId,
      clientName: typeof body?.clientName === 'string' ? body.clientName : snapshotName,
      clientEmail: typeof body?.clientEmail === 'string' ? body.clientEmail : snapshotEmail,
      // Field leaves this empty unless the channel was asked for; the number
      // itself lives on the snapshot below.
      clientPhone: sendSms
        ? (typeof body?.clientPhone === 'string' ? body.clientPhone : snapshotPhone)
        : (typeof body?.clientPhone === 'string' ? body.clientPhone : null),
      ...(unregistered
        ? {
          billTo: {
            kind: 'unregistered',
            snapshot: { name: snapshotName, phone: snapshotPhone, email: snapshotEmail },
          },
        }
        : {}),
      lineItems,
      dueDate: typeof body?.dueDate === 'string' ? body.dueDate : TODAY,
      status: 'Draft',
      currency: typeof body?.currency === 'string' ? body.currency : 'JPY',
      subtotalAmount,
      taxAmount,
      totalAmount: subtotalAmount + taxAmount,
      paymentLinkUrl: null,
      paymentLinkStatus: 'Pending',
      emailDeliveryStatus: sendEmail ? 'Pending' : null,
      smsDeliveryStatus: sendSms ? 'Pending' : null,
      notes: typeof body?.notes === 'string' ? body.notes : null,
      sentAt: null,
      paidAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    }
    mockInvoices.push(created)
    return hit(cloneMockInvoice(created))
  }

  if (pathname === '/v1/erp/customers' && method === 'POST') {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name) return error(400, 'customer name is required')
    const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
    // Field derives the customer id from the key, so a second press of the
    // button reaches the first customer instead of a namesake beside it.
    const existing = idempotencyKey
      ? mockCustomers.find(customer => customer.id === `cus_mock_key_${idempotencyKey}`)
      : undefined
    if (existing) return hit({ id: existing.id })
    const created = {
      id: idempotencyKey
        ? `cus_mock_key_${idempotencyKey}`
        : `cus_mock_${mockCustomers.length + 1}`,
      name,
      ...(typeof body?.phone === 'string' && body.phone.trim()
        ? { phone: body.phone.trim() }
        : {}),
      ...(typeof body?.email === 'string' && body.email.trim()
        ? { email: body.email.trim() }
        : {}),
    }
    mockCustomers.push(created)
    // ERP answers with the id alone; the caller already holds what it sent.
    return hit({ id: created.id })
  }

  const invoiceResendMatch = pathname.match(/^\/v1\/invoices\/([^/]+)\/payment-link\/resend$/)
  if (invoiceResendMatch && method === 'POST') {
    const invoiceId = decodeURIComponent(invoiceResendMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return error(404, 'Mock Field API invoice was not found')
    if (invoice.status === 'Paid') return error(400, 'Paid invoices cannot be resent')
    invoice.paymentLinkUrl = `https://example.com/pay/${invoice.id}`
    invoice.paymentLinkStatus = 'Ready'
    if (body?.sendEmail !== false) invoice.emailDeliveryStatus = 'Sent'
    if (body?.sendSms === true) invoice.smsDeliveryStatus = 'Sent'
    invoice.status = 'Sent'
    invoice.sentAt = NOW
    invoice.updatedAt = NOW
    return hit(cloneMockInvoice(invoice))
  }

  const invoiceFulfillMatch = pathname.match(/^\/v1\/invoices\/([^/]+)\/fulfill$/)
  if (invoiceFulfillMatch && method === 'POST') {
    const invoiceId = decodeURIComponent(invoiceFulfillMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return error(404, 'Mock Field API invoice was not found')
    if (invoice.status === 'Paid') return error(409, 'Paid invoices cannot be fulfilled')
    invoice.paymentLinkUrl = `https://example.com/pay/${invoice.id}`
    invoice.paymentLinkStatus = 'Ready'
    if (invoice.emailDeliveryStatus !== null) invoice.emailDeliveryStatus = 'Sent'
    if (invoice.smsDeliveryStatus !== null) invoice.smsDeliveryStatus = 'Sent'
    invoice.status = 'Sent'
    invoice.sentAt = NOW
    invoice.updatedAt = NOW
    return hit(cloneMockInvoice(invoice))
  }

  const invoiceUpdateMatch = pathname.match(/^\/v1\/invoices\/([^/]+)$/)
  if (invoiceUpdateMatch && method === 'PATCH') {
    const invoiceId = decodeURIComponent(invoiceUpdateMatch[1] ?? '')
    const invoice = mockInvoices.find(item => item.id === invoiceId)
    if (!invoice) return error(404, 'Mock Field API invoice was not found')
    if (invoice.status === 'Paid') return error(409, 'Paid invoices cannot be updated')
    if (body?.status === 'Paid') return error(409, 'Paid status is provider-controlled')
    if (body?.status !== undefined) {
      if (typeof body.status !== 'string' || !MOCK_EDITABLE_INVOICE_STATUSES.has(body.status as MockInvoice['status'])) {
        return error(400, 'invoice status is not editable')
      }
      invoice.status = body.status as MockInvoice['status']
    }
    if (body?.createPaymentLink === true) {
      invoice.paymentLinkUrl = `https://example.com/pay/${invoice.id}`
      invoice.paymentLinkStatus = 'Ready'
    }
    if (body?.sendEmail === true) {
      invoice.emailDeliveryStatus = 'Sent'
      invoice.sentAt = NOW
    }
    invoice.updatedAt = NOW
    return hit(cloneMockInvoice(invoice))
  }

  if (pathname === '/v1/course/feature-deliveries/evaluate' && method === 'POST') {
    // Mock mode runs with delivery enforcement off, like a fresh deployment.
    return hit({ enforcement: 'off', values: [] })
  }

  if (pathname === '/v1/course/feature-flags/evaluate' && method === 'POST') {
    // Mock mode behaves like an all-enabled flag store so gated features stay
    // reachable in fixture-driven development.
    const keys = Array.isArray(body?.keys) ? (body.keys as unknown[]) : []
    return hit({
      values: keys
        .filter((key): key is string => typeof key === 'string')
        .map(key => ({ key, enabled: true })),
    })
  }

  if (pathname === '/v1/course/customer-consent-items' && method === 'POST') {
    const consentKey = typeof body?.consentKey === 'string' ? body.consentKey.trim() : ''
    const label = typeof body?.label === 'string' ? body.label.trim() : ''
    if (!consentKey || !label) return error(400, 'consentKey and label are required')
    if (mockReceptionConsentItems.some(item => item.consentKey === consentKey)) {
      return error(400, `consent item already exists: ${consentKey}`)
    }
    const created: MockReceptionConsentItem = {
      id: `mci_${consentKey}`,
      consentKey,
      label,
      body: typeof body?.body === 'string' && body.body.trim() ? body.body.trim() : null,
      required: body?.required === true,
      termsVersion: typeof body?.termsVersion === 'string' && body.termsVersion.trim()
        ? body.termsVersion.trim()
        : '1',
      active: true,
      sortOrder: typeof body?.sortOrder === 'number'
        ? body.sortOrder
        : mockReceptionConsentItems.length,
    }
    mockReceptionConsentItems.push(created)
    return hit({ ...created })
  }

  const consentItemMatch = pathname.match(/^\/v1\/course\/customer-consent-items\/([^/]+)$/)
  if (consentItemMatch && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(consentItemMatch[1])
    const existing = mockReceptionConsentItems.find(item => item.id === id)
    if (!existing) return error(404, 'consent item not found')
    if (method === 'DELETE') {
      existing.active = false
      return hit(null)
    }
    const label = typeof body?.label === 'string' ? body.label.trim() : existing.label
    if (!label) return error(400, 'consent label is required')
    const nextBody = body && 'body' in body
      ? (typeof body.body === 'string' && body.body.trim() ? body.body.trim() : null)
      : existing.body
    if (label !== existing.label || nextBody !== existing.body) {
      existing.termsVersion = nextMockTermsVersion(existing.termsVersion)
    }
    existing.label = label
    existing.body = nextBody
    if (typeof body?.required === 'boolean') existing.required = body.required
    if (typeof body?.active === 'boolean') existing.active = body.active
    return hit({ ...existing })
  }

  if (pathname === '/v1/course/customer-reception-fields' && method === 'PUT') {
    const incoming = Array.isArray(body?.items) ? body.items : null
    if (!incoming) return error(400, "request field 'items' must be an array")
    mockReceptionFields = incoming.flatMap(item => {
      if (typeof item !== 'object' || item === null) return []
      const raw = item as Record<string, unknown>
      if (typeof raw.fieldKey !== 'string' || !raw.fieldKey.trim()) return []
      return [{
        fieldKey: raw.fieldKey.trim(),
        kind: raw.kind === 'custom' ? 'custom' as const : 'standard' as const,
        fieldType: typeof raw.fieldType === 'string' ? raw.fieldType : 'text',
        enabled: raw.enabled === true,
        required: raw.required === true,
        label: typeof raw.label === 'string' ? raw.label : '',
        customLabel: typeof raw.customLabel === 'boolean'
          ? raw.customLabel
          : typeof raw.label === 'string' && raw.label.trim().length > 0,
        sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 0,
        options: Array.isArray(raw.options)
          ? raw.options.filter((option): option is string => typeof option === 'string')
          : [],
      }]
    })
    return hit({ items: cloneMockReceptionFields() })
  }

  if (pathname === '/v1/course/customer-reception-fields/analysis' && method === 'POST') {
    if (typeof FormData === 'undefined' || !(init?.body instanceof FormData)) {
      return error(400, "multipart field 'file' is required")
    }
    // Keep this response intentionally narrower than the saved settings. The
    // real Field analyzer may return only the fields it found on this paper;
    // the UI must merge them and preserve CourseBoard custom fields.
    return hit({
      fields: [
        {
          fieldKey: 'name',
          kind: 'standard',
          fieldType: 'text',
          enabled: true,
          required: true,
          label: '氏名',
          customLabel: false,
          sortOrder: 0,
          options: [],
        },
        {
          fieldKey: 'name_kana',
          kind: 'standard',
          fieldType: 'text',
          enabled: true,
          required: false,
          label: 'フリガナ',
          customLabel: true,
          sortOrder: 1,
          options: [],
        },
        {
          fieldKey: 'phone',
          kind: 'standard',
          fieldType: 'tel',
          enabled: true,
          required: true,
          label: 'ご連絡先',
          customLabel: true,
          sortOrder: 2,
          options: [],
        },
        {
          fieldKey: 'email',
          kind: 'standard',
          fieldType: 'email',
          enabled: false,
          required: false,
          label: 'メールアドレス',
          customLabel: false,
          sortOrder: 3,
          options: [],
        },
        {
          fieldKey: 'membership_class',
          kind: 'custom',
          fieldType: 'select',
          enabled: true,
          required: false,
          label: '会員区分',
          customLabel: true,
          sortOrder: 7,
          options: ['正会員', 'ゲスト'],
        },
        {
          fieldKey: 'customer_subject',
          kind: 'custom',
          fieldType: 'text',
          enabled: true,
          required: false,
          label: '申込者区分',
          customLabel: true,
          sortOrder: 8,
          options: [],
        },
      ],
      consentItems: [
        {
          consentKey: 'golf_photo_release_new',
          label: 'クラブ便りへの写真掲載に同意する',
          body: 'クラブ便りや公式サイトにプレー中の写真を掲載することがあります。',
          required: false,
        },
      ],
      warnings: ['「申込者区分」はCourseBoardの受付票項目として保存できないため、取り込みません。'],
      previewImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    })
  }

  if (
    /^\/v1\/course\/customers\/[^/]+\/reception-values$/.test(pathname)
    && method === 'PUT'
  ) {
    return hit({ recorded: true })
  }

  if (pathname === '/v1/course/customers/reception-draft/jobs' && method === 'POST') {
    const idempotencyKey = typeof body?.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : ''
    const incomingSheets = Array.isArray(body?.sheets) ? body.sheets : null
    if (!idempotencyKey || !incomingSheets || incomingSheets.length === 0 || incomingSheets.length > MAX_RECEPTION_BATCH_SHEETS) {
      return error(400, `idempotencyKey and 1 to ${MAX_RECEPTION_BATCH_SHEETS} sheets are required`)
    }

    const existingId = mockReceptionOcrJobKeys.get(idempotencyKey)
    const existingJob = existingId ? mockReceptionOcrJobs.get(existingId) : undefined
    if (existingJob) return hit(mockReceptionOcrJobResponse(existingJob, true))

    const sheets = incomingSheets.flatMap(value => {
      if (typeof value !== 'object' || value === null) return []
      const sheet = value as Record<string, unknown>
      if (typeof sheet.contentType !== 'string' || typeof sheet.size !== 'number') return []
      return [{ contentType: sheet.contentType, size: sheet.size }]
    })
    if (sheets.length !== incomingSheets.length) return error(400, 'invalid sheet metadata')
    if (sheets.some(sheet => sheet.size <= 0 || sheet.size > MAX_RECEPTION_JOB_SHEET_BYTES)) {
      return error(400, 'each sheet must be between 1 byte and 64 MiB')
    }
    if (sheets.reduce((total, sheet) => total + sheet.size, 0) > MAX_RECEPTION_JOB_UPLOAD_BYTES) {
      return error(400, 'sheets together must be at most 1 GiB')
    }

    const sequence = mockReceptionOcrJobSequence++
    const id = 'mock_reception_ocr_' + sequence
    const uploads = sheets.map((_, index) => ({
      storageKey: id + '/' + index,
      uploadUrl: 'mock://' + id + '/' + index,
      expiresAt: NOW,
    }))
    const job: MockReceptionOcrJob = {
      id,
      idempotencyKey,
      status: 'uploading',
      completedUnits: 0,
      totalUnits: null,
      draft: { visitors: [], warnings: [] },
      sheets,
      uploads,
    }
    mockReceptionOcrJobs.set(id, job)
    mockReceptionOcrJobKeys.set(idempotencyKey, id)
    return hit(mockReceptionOcrJobResponse(job, true))
  }

  const receptionOcrJobStepMatch = pathname.match(
    /^\/v1\/course\/customers\/reception-draft\/jobs\/([^/]+)\/(confirm|advance)$/,
  )
  if (receptionOcrJobStepMatch && method === 'POST') {
    const id = decodeURIComponent(receptionOcrJobStepMatch[1] ?? '')
    const step = receptionOcrJobStepMatch[2]
    const job = mockReceptionOcrJobs.get(id)
    if (!job) return error(404, 'reception OCR job was not found')
    if (step === 'confirm') {
      if (job.status === 'uploading') {
        job.status = 'ready'
        job.totalUnits = job.sheets.length
      }
      return hit(mockReceptionOcrJobResponse(job))
    }
    if (job.status === 'uploading') return error(409, 'reception OCR job uploads are not confirmed')
    if (job.status === 'ready' || job.status === 'running') {
      job.status = 'running'
      job.completedUnits += 1
      if (job.completedUnits >= (job.totalUnits ?? job.sheets.length)) {
        job.status = 'completed'
        job.draft = mockReceptionOcrDraft()
      }
    }
    return hit(mockReceptionOcrJobResponse(job))
  }

  const receptionOcrJobCancelMatch = pathname.match(
    /^\/v1\/course\/customers\/reception-draft\/jobs\/([^/]+)$/,
  )
  if (receptionOcrJobCancelMatch && method === 'DELETE') {
    const id = decodeURIComponent(receptionOcrJobCancelMatch[1] ?? '')
    const job = mockReceptionOcrJobs.get(id)
    if (!job) return error(404, 'reception OCR job was not found')
    if (job.status !== 'completed' && job.status !== 'cancelled') job.status = 'cancelled'
    return hit(mockReceptionOcrJobResponse(job))
  }

  if (pathname === '/v1/course/customers/reception-draft' && method === 'POST') {
    if (typeof FormData === 'undefined' || !(init?.body instanceof FormData)) {
      return error(400, "multipart field 'file' is required")
    }
    // A read good enough to be worth checking, and wrong in the ways a real one
    // is: a kana nobody wrote down, a row whose name the scan lost, a tick box
    // the copy was too faint to resolve. The screen exists for exactly these
    // rows, so the fixture has to contain them.
    return hit({
      visitors: [
        {
          name: '本田 康彦',
          nameKana: 'ホンダ ヤスヒコ',
          phone: '090-1234-5678',
          email: 'honda@example.com',
          birthDate: '1978-04-03',
          sex: '男性',
          address: {
            postalCode: '100-0001',
            state: '東京都',
            city: '千代田区',
            address1: '千代田1-1-1',
            address2: 'サンプルビル',
          },
          customFields: {
            membership_class: '正会員',
            newsletter: true,
          },
          consents: [
            { key: 'golf_antisocial_and_course_terms', accepted: true },
            { key: 'golf_cart_terms', accepted: true },
            // Ticked on the paper as "no contact please", which reaches the
            // screen already flipped into "may we contact you".
            { key: 'golf_marketing_contact', accepted: false },
            { key: 'golf_photo_release', accepted: true },
          ],
        },
        {
          name: '増田 公陽',
          nameKana: 'マスダ キミハル',
          phone: '090-2222-3333',
          consents: [
            { key: 'golf_antisocial_and_course_terms', accepted: true },
            { key: 'golf_cart_terms', accepted: false },
            { key: 'golf_marketing_contact', accepted: true },
            { key: 'golf_photo_release', accepted: false },
          ],
        },
        // The declaration could not be resolved: the row cannot be registered
        // until the desk looks at the original and ticks it.
        { name: '辻 俊行', consents: [{ key: 'golf_cart_terms', accepted: true }] },
        { phone: '080-4444-5555' },
      ],
      warnings: ['読み取れない項目があります。原本を見ながらすべての項目を確認してください。'],
    })
  }

  if (pathname === '/v1/course/reservation-cancellations/fees' && method === 'POST') {
    const decisions = Array.isArray(body?.decisions) ? body.decisions : []
    for (const decision of decisions as Array<Record<string, unknown>>) {
      const reservationId = String(decision.reservationId ?? '')
      if (!reservationId) continue
      mockCancellationFeeDecisions.set(reservationId, {
        feeState: decision.state,
        ...(decision.invoiceId ? { feeInvoiceId: decision.invoiceId } : {}),
        ...(typeof decision.amount === 'number' ? { feeAmount: decision.amount } : {}),
        ...(decision.note ? { feeNote: decision.note } : {}),
        feeSettledAt: new Date().toISOString(),
      })
    }
    return hit({ updated: decisions.length })
  }

  if (pathname === '/v1/course/customers' && method === 'POST') {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name) return error(400, 'customer name is required')
    const created = {
      id: `cus_mock_${mockCustomers.length + 1}`,
      name,
      ...(typeof body?.nameKana === 'string' && body.nameKana.trim()
        ? { nameKana: body.nameKana.trim() }
        : {}),
      ...(typeof body?.phone === 'string' && body.phone.trim()
        ? { phone: body.phone.trim() }
        : {}),
      ...(typeof body?.email === 'string' && body.email.trim()
        ? { email: body.email.trim() }
        : {}),
    }
    mockCustomers.push(created)
    return hit(created)
  }

  const deleteCustomerMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)$/)
  if (deleteCustomerMatch && method === 'DELETE') {
    const customerId = decodeURIComponent(deleteCustomerMatch[1] ?? '')
    const index = mockCustomers.findIndex(customer => customer.id === customerId)
    if (index < 0) return error(404, 'Customer not found')
    mockCustomers.splice(index, 1)
    return hit(null)
  }

  if (pathname === '/v1/course/membership-plans' && method === 'POST') {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name) return error(400, 'plan name is required')
    const created = {
      id: `plan_mock_${mockMembershipPlans.length + 1}`,
      name,
      description: body?.description ?? null,
      feeJpy: body?.feeJpy ?? null,
      validDays: body?.validDays ?? null,
      active: true,
      sortOrder: typeof body?.sortOrder === 'number' ? body.sortOrder : mockMembershipPlans.length,
    }
    mockMembershipPlans.push(created)
    return hit(created)
  }

  const planWriteMatch = pathname.match(/^\/v1\/course\/membership-plans\/([^/]+)$/)
  if (planWriteMatch && method === 'PATCH') {
    const planId = decodeURIComponent(planWriteMatch[1] ?? '')
    const plan = mockMembershipPlans.find(candidate => candidate.id === planId)
    if (!plan) return error(404, 'membership plan not found')
    if (typeof body?.name === 'string') plan.name = body.name.trim()
    // Explicit null clears the value, which is how the editor empties a fee.
    if ('description' in (body ?? {})) plan.description = body?.description ?? null
    if ('feeJpy' in (body ?? {})) plan.feeJpy = body?.feeJpy ?? null
    if ('validDays' in (body ?? {})) plan.validDays = body?.validDays ?? null
    if (typeof body?.active === 'boolean') plan.active = body.active
    if (typeof body?.sortOrder === 'number') plan.sortOrder = body.sortOrder
    return hit(plan)
  }

  const memberNumberMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)\/member-number$/)
  if (memberNumberMatch && method === 'PUT') {
    const customerId = decodeURIComponent(memberNumberMatch[1] ?? '')
    const next = String((body as { memberNumber?: unknown })?.memberNumber ?? '').trim()
    // Blank withdraws it, exactly as the server does.
    if (next) mockMemberNumbers.set(customerId, next)
    else mockMemberNumbers.delete(customerId)
    return hit(mockMembershipOf(customerId))
  }

  const membershipGrantMatch = pathname.match(/^\/v1\/course\/customers\/([^/]+)\/membership$/)
  if (membershipGrantMatch && method === 'POST') {
    const customerId = decodeURIComponent(membershipGrantMatch[1] ?? '')
    const planId = typeof body?.planId === 'string' ? body.planId : ''
    if (!mockMembershipPlans.some(plan => plan.id === planId)) {
      return error(404, 'membership plan not found')
    }
    mockMembershipAssignments.set(customerId, planId)
    return hit(mockMembershipOf(customerId))
  }

  if (
    pathname === '/v1/course/reservation-report-imports/preview'
    && method === 'POST'
  ) {
    const year = Number(multipartText(init, 'year') ?? '2026')
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      return error(400, 'year must be a valid calendar year')
    }
    if (!isMockPdfRotation(multipartText(init, 'rotation'))) {
      return error(400, 'rotation must be 0, 90, 180, or 270')
    }
    const headers = ['施設', '日付', '時間帯', '組数', 'キャ付']
    const defaultColumnMappings: Record<string, string> = {
      facilityName: '施設',
      date: '日付',
      dayPart: '時間帯',
      groupCount: '組数',
      caddieAttachedGroupCount: 'キャ付',
    }
    const rawColumnMappings = multipartText(init, 'columnMappings')
    let columnMappings = defaultColumnMappings
    if (rawColumnMappings) {
      try {
        const parsed = JSON.parse(rawColumnMappings) as Record<string, unknown>
        columnMappings = Object.fromEntries(
          Object.entries(parsed).map(([target, source]) => [target, String(source)]),
        )
      } catch {
        return error(400, 'columnMappings must be valid JSON')
      }
      const selected = Object.values(columnMappings)
      if (
        Object.keys(columnMappings).length !== Object.keys(defaultColumnMappings).length
        || Object.keys(defaultColumnMappings).some(target => !columnMappings[target])
        || selected.some(source => !headers.includes(source))
        || new Set(selected).size !== selected.length
      ) {
        return error(400, 'every CourseBoard field must have one distinct source column')
      }
    }
    const rows = mockReservationReportRows(year)
    return hit({
      sourceSystem: MOCK_RESERVATION_REPORT_SOURCE,
      sourceFileSha256: 'mock-report-sha256',
      normalizedFingerprint: rawColumnMappings
        ? 'mock-user-normalized-fingerprint'
        : 'mock-normalized-fingerprint',
      facilities: MOCK_RESERVATION_REPORT_FACILITIES.map(facility => ({ ...facility })),
      rows,
      analysis: {
        sourceType: 'xlsx',
        sheetNames: ['日別予約状況'],
        selectedSheet: '日別予約状況',
        headerRow: 1,
        headers,
        mapping: {
          mode: rawColumnMappings ? 'user' : 'alias',
          fields: Object.entries(defaultColumnMappings).map(([target, defaultSource]) => ({
            source: columnMappings[target] ?? defaultSource,
            target,
            required: true,
            confidence: 1,
            explanation: rawColumnMappings ? 'CourseBoardで利用者が確認' : '既知の列名から判定',
            samples: target === 'facilityName' ? ['真駒内'] : [],
          })),
          notes: rawColumnMappings ? '利用者が列対応を確認しました。' : null,
        },
        warnings: [],
      },
      totals: {
        facilityCount: MOCK_RESERVATION_REPORT_FACILITIES.length,
        rowCount: rows.length,
        groupCount: rows.reduce((sum, row) => sum + row.groupCount, 0),
        caddieAttachedGroupCount: rows.reduce(
          (sum, row) => sum + row.caddieAttachedGroupCount,
          0,
        ),
      },
      // The fixture report is internally consistent, so it has nothing for the
      // desk to compare against the original.
      review: [],
    })
  }

  if (pathname === '/v1/course/reservation-report-imports' && method === 'POST') {
    const year = Number(multipartText(init, 'year') ?? '2026')
    if (!isMockPdfRotation(multipartText(init, 'rotation'))) {
      return error(400, 'rotation must be 0, 90, 180, or 270')
    }
    const rawMappings = multipartText(init, 'courseMappings')
    const rawColumnMappings = multipartText(init, 'columnMappings')
    const normalizedFingerprint = multipartText(init, 'normalizedFingerprint')
    if (!rawColumnMappings) {
      return error(400, 'columnMappings is required for analyzed table imports')
    }
    if (normalizedFingerprint !== 'mock-user-normalized-fingerprint') {
      return error(409, 'the report changed while it was being analyzed; preview it again')
    }
    let mappings: Record<string, string> = {}
    try {
      const parsed = rawMappings ? JSON.parse(rawMappings) as unknown : null
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        mappings = Object.fromEntries(
          Object.entries(parsed).map(([key, value]) => [key, String(value)]),
        )
      }
    } catch {
      return error(400, 'courseMappings must be valid JSON')
    }
    const rows = mockReservationReportRows(year)
    const selectedCourses = new Set<string>()
    for (const facility of MOCK_RESERVATION_REPORT_FACILITIES) {
      const golfCourseId = mappings[facility.sourceCourseKey]?.trim()
      // Missing is intentional: preserve the facility aggregate without
      // inventing a CourseBoard course.
      if (!golfCourseId) continue
      if (selectedCourses.has(golfCourseId)) return error(400, 'course mappings must be unique')
      selectedCourses.add(golfCourseId)
    }
    let createdCount = 0
    let updatedCount = 0
    let unchangedCount = 0
    for (const row of rows) {
      const golfCourseId = mappings[row.sourceCourseKey]?.trim() || null
      const key = `${row.sourceCourseKey}:${row.date}:${row.dayPart}`
      const index = mockReservationReportEntries.findIndex(entry => (
        `${entry.sourceCourseKey}:${entry.date}:${entry.dayPart}` === key
      ))
      const existing = index >= 0 ? mockReservationReportEntries[index] : undefined
      const next: MockReservationReportEntry = {
        ...row,
        id: existing?.id ?? `report_${key}`,
        golfCourseId,
        sourceFileSha256: 'mock-report-sha256',
        updatedAt: NOW,
      }
      if (!existing) createdCount += 1
      else if (
        existing.golfCourseId !== next.golfCourseId
        || existing.groupCount !== next.groupCount
        || existing.caddieAttachedGroupCount !== next.caddieAttachedGroupCount
        || existing.sourceFileSha256 !== next.sourceFileSha256
      ) updatedCount += 1
      else unchangedCount += 1
      if (index >= 0) mockReservationReportEntries[index] = next
      else mockReservationReportEntries.push(next)
    }
    saveMockWrites('reservationReportEntries', mockReservationReportEntries)
    return hit({
      createdCount,
      updatedCount,
      unchangedCount,
      totals: {
        facilityCount: MOCK_RESERVATION_REPORT_FACILITIES.length,
        rowCount: rows.length,
        groupCount: rows.reduce((sum, row) => sum + row.groupCount, 0),
        caddieAttachedGroupCount: rows.reduce(
          (sum, row) => sum + row.caddieAttachedGroupCount,
          0,
        ),
      },
      items: mockReservationReportEntries.map(entry => ({ ...entry })),
    })
  }

  // Desk marks and group detail are CourseBoard's own writes, so they never
  // reach a Field path; keeping them in the fixture store lets the ledger's
  // whole edit loop be walked through without a backend.
  if (pathname === '/v1/course/reservations' && method === 'POST') {
    const golfCourseId = typeof body?.golfCourseId === 'string' ? body.golfCourseId.trim() : ''
    const resourceId = typeof body?.resourceId === 'string' ? body.resourceId.trim() : ''
    const date = typeof body?.date === 'string' ? body.date : ''
    const teeTime = typeof body?.teeTime === 'string' ? body.teeTime : ''
    const customerName = typeof body?.customerName === 'string' ? body.customerName.trim() : ''
    const durationMinutes = body?.durationMinutes
    const quantity = body?.quantity

    if (!golfCourseId) return error(400, 'golfCourseId is required')
    if (!resourceId) return error(400, 'resourceId is required')
    if (!customerName) return error(400, 'customerName is required')
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) {
      return error(400, 'quantity must be positive')
    }
    if (
      typeof durationMinutes !== 'number'
      || !Number.isInteger(durationMinutes)
      || durationMinutes <= 0
      || durationMinutes > 24 * 60
    ) {
      return error(400, 'durationMinutes must be between 1 minute and 24 hours')
    }
    if (!isMockDate(date) || !isMockTeeTime(teeTime)) {
      return error(400, 'date and teeTime are required')
    }
    if (body?.reservationServiceId != null && typeof body.reservationServiceId !== 'string') {
      return error(400, 'reservationServiceId must be a string')
    }

    const course = mockCourses.find(item => item.id === golfCourseId && item.isActive)
    if (!course || resourceId !== mockReservationResourceId(course.id)) {
      return error(400, '選択したコースとスタート枠が一致しません。台帳を読み込み直してください')
    }

    // Match CreateReservationUseCase: a missing/inactive generated row and a
    // row with no groups left are both the public 409 stale-ledger contract.
    const generatedSlotExists = mockSlotTimes(course).includes(teeTime)
    const bookedGroups = mockTeeReservations.filter(
      reservation =>
        reservation.golfCourseId === golfCourseId
        && reservation.teeTime.startsWith(`${date}T${teeTime}:`),
    ).length
    if (!generatedSlotExists || bookedGroups >= MOCK_SLOT_CAPACITY) {
      return error(409, 'この枠はちょうど埋まりました')
    }

    const reservationServiceId = typeof body?.reservationServiceId === 'string'
      ? body.reservationServiceId
      : null
    const product = mockProducts.find(item => item.reservationServiceId === reservationServiceId)
    const sequence = `${Date.now()}_${mockTeeReservations.length + 1}`
    // The booking sheet asks for the group detail while the caller is on the
    // phone, and the real use case stores it with the booking. Dropping it here
    // made a freshly booked row read back empty on the fixtures.
    const party = {
      ...(body?.competitionName ? { competitionName: String(body.competitionName) } : {}),
      ...(body?.organizer ? { organizer: String(body.organizer) } : {}),
      ...(typeof body?.groupNumber === 'number' ? { groupNumber: body.groupNumber } : {}),
      players: Array.isArray(body?.players) ? body.players : [],
      ...(body?.remarks && typeof body.remarks === 'object' && Object.keys(body.remarks).length > 0
        ? { remarks: body.remarks }
        : {}),
    }
    const created: MockTeeReservation = {
      id: `res_mock_${sequence}`,
      reservationNumber: `R-MOCK-${sequence}`,
      reservationServiceId,
      displayName: product?.displayName ?? null,
      golfCourseId,
      courseName: course.name,
      teeTime: `${date}T${teeTime}:00+09:00`,
      durationMinutes,
      playType: product?.playType === 'self' ? 'self' : 'caddie',
      partySize: quantity,
      partyName: customerName,
      status: 'confirmed',
      holes: product?.holeCount ?? 18,
      party,
      // This is added by the real CourseBoard use case on its outbound Field
      // request, rather than posted by NewReservationEditor.
      prepaymentPolicy: 'none',
    }
    mockTeeReservations.push(created)
    saveMockWrites('teeReservations', mockTeeReservations)
    mockParties[created.id] = party
    saveMockWrites('parties', mockParties)
    return hit({ id: created.id })
  }

  const cancelMatch = /^\/v1\/course\/reservations\/([^/]+)\/cancel$/.exec(pathname)
  if (cancelMatch && method === 'POST') {
    const reservationId = decodeURIComponent(cancelMatch[1] ?? '')
    const reason = body?.reason
    if (reason != null && typeof reason !== 'string') {
      return error(400, 'reason must be a string')
    }
    if (typeof reason === 'string' && [...reason.trim()].length > 500) {
      return error(400, 'the cancellation reason is too long')
    }
    const index = mockTeeReservations.findIndex(item => item.id === reservationId)
    if (index < 0) return error(404, 'Mock Field API has no such reservation')
    mockTeeReservations.splice(index, 1)
    delete mockParties[reservationId]
    // The API takes the caddies off a group it cancels; a mock that left them
    // assigned would show a caddie booked for a round that no longer exists.
    for (const assignment of mockAssignments) {
      if (assignment.reservationId === reservationId && assignment.status !== 'cancelled') {
        assignment.status = 'cancelled'
      }
    }
    saveMockWrites('teeReservations', mockTeeReservations)
    saveMockWrites('parties', mockParties)
    return hit(null)
  }

  if (pathname === '/v1/course/course-order' && method === 'PUT') {
    const ids = Array.isArray(body?.golfCourseIds) ? (body.golfCourseIds as string[]) : []
    const known = mockCourses.map(course => course.id)
    mockCourseOrder.splice(0, mockCourseOrder.length, ...ids.filter(id => known.includes(id)))
    saveMockWrites('courseOrder', mockCourseOrder)
    return hit({ golfCourseIds: [...mockCourseOrder] })
  }

  if (pathname === '/v1/course/player-tag-options' && method === 'PUT') {
    const values = Array.isArray(body?.items) ? (body.items as unknown[]) : []
    const labels = values
      .filter((value): value is string => typeof value === 'string')
      .map(value => value.trim())
      .filter(Boolean)
    if (new Set(labels).size !== labels.length) {
      return error(400, 'the same player category appears twice')
    }
    mockPlayerTagOptions.splice(0, mockPlayerTagOptions.length, ...labels)
    saveMockWrites('playerTagOptions', mockPlayerTagOptions)
    return hit({ items: [...mockPlayerTagOptions] })
  }

  const reassignMatch = pathname.match(
    /^\/v1\/course\/caddie-assignments\/([^/]+)\/reassignment$/,
  )
  if (reassignMatch && method === 'PUT') {
    const assignmentId = decodeURIComponent(reassignMatch[1] ?? '')
    const index = mockAssignments.findIndex(item => item.id === assignmentId)
    if (index < 0) return error(404, `Mock assignment ${assignmentId} was not found`)
    const current = mockAssignments[index]!
    const caddieProfileId = String(body?.caddieProfileId ?? current.caddieProfileId)
    const reservationId = String(body?.reservationId ?? current.reservationId)
    const scheduledAt = String(body?.scheduledAt ?? current.scheduledAt)
    // The API refuses a group somebody else is on; the mock refuses it too, so
    // the message can be seen without a backend.
    const taken = mockAssignments.some(
      item =>
        item.id !== assignmentId
        && item.reservationId === reservationId
        && item.status !== 'cancelled',
    )
    if (taken) {
      return error(400, 'this group already has a caddie; release that assignment first')
    }
    const updated = {
      ...current,
      caddieProfileId,
      reservationId,
      scheduledAt,
      // The label belongs to the group the row was filed against, so a move
      // to another group leaves it behind — the same as the API does.
      roundReference:
        reservationId === current.reservationId ? current.roundReference : '',
    }
    mockAssignments[index] = updated as typeof current
    return hit(updated)
  }

  if (pathname === '/v1/course/caddie-duties' && method === 'PUT') {
    const values = Array.isArray(body?.items) ? (body.items as unknown[]) : []
    const labels = values
      .filter((value): value is string => typeof value === 'string')
      .map(value => value.trim())
      .filter(Boolean)
    if (new Set(labels).size !== labels.length) {
      return error(400, 'the same caddie duty appears twice')
    }
    mockCaddieDuties.splice(0, mockCaddieDuties.length, ...labels)
    saveMockWrites('caddieDuties', mockCaddieDuties)
    return hit({ items: [...mockCaddieDuties] })
  }

  if (pathname === '/v1/course/caddie-duty-assignments' && method === 'POST') {
    const caddieProfileId = String(body?.caddieProfileId ?? '')
    const date = String(body?.date ?? TODAY)
    const dutyLabel = String(body?.dutyLabel ?? '').trim()
    const startTime = body?.startTime == null ? '00:00' : String(body.startTime)
    const endTime = body?.endTime == null ? '24:00' : String(body.endTime)
    // The API refuses a job the club never arranged, and hours already spoken
    // for; the mock refuses them too, so the messages can be seen without a
    // backend.
    if (!mockCaddieDuties.includes(dutyLabel)) {
      return error(400, 'that is not one of this club\u2019s duties; add it to the list first')
    }
    if (dutyMinutes(endTime) <= dutyMinutes(startTime)) {
      return error(400, 'the work ends before it starts')
    }
    const clashes = mockCaddieDutyAssignments.some(
      duty =>
        duty.caddieProfileId === caddieProfileId
        && duty.date === date
        && dutyMinutes(duty.startTime) !== dutyMinutes(startTime)
        && dutyMinutes(duty.startTime) < dutyMinutes(endTime)
        && dutyMinutes(startTime) < dutyMinutes(duty.endTime),
    )
    if (clashes) {
      return error(400, 'this caddie is already on other work over those hours')
    }
    const stored: MockCaddieDuty = {
      id: `duty_${caddieProfileId}_${date}_${dutyMinutes(startTime)}`,
      caddieProfileId,
      date,
      dutyLabel,
      startTime,
      endTime,
      allDay: startTime === '00:00' && endTime === '24:00',
      note: body?.note == null ? null : String(body.note),
      updatedBy: body?.updatedBy == null ? null : String(body.updatedBy),
    }
    const at = mockCaddieDutyAssignments.findIndex(duty => duty.id === stored.id)
    if (at >= 0) mockCaddieDutyAssignments.splice(at, 1, stored)
    else mockCaddieDutyAssignments.push(stored)
    saveMockWrites('caddieDutyAssignments', mockCaddieDutyAssignments)
    return hit(stored)
  }

  const dutyIdMatch = pathname.match(/^\/v1\/course\/caddie-duty-assignments\/([^/]+)$/)
  if (dutyIdMatch && method === 'DELETE') {
    const dutyId = decodeURIComponent(dutyIdMatch[1] ?? '')
    const at = mockCaddieDutyAssignments.findIndex(duty => duty.id === dutyId)
    if (at >= 0) mockCaddieDutyAssignments.splice(at, 1)
    saveMockWrites('caddieDutyAssignments', mockCaddieDutyAssignments)
    return hit(null)
  }

  if (pathname === '/v1/course/pricing-settings' && method === 'PUT') {
    const ratio = Number(body?.taxableRatio)
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
      return error(400, 'the taxable share must be between 0 and 1')
    }
    Object.assign(mockPricingSettings, {
      prefecture: typeof body?.prefecture === 'string' && body.prefecture.trim() !== ''
        ? body.prefecture.trim()
        : null,
      taxGrade: typeof body?.taxGrade === 'string' && body.taxGrade.trim() !== ''
        ? body.taxGrade.trim()
        : null,
      taxableRatio: ratio,
      priceElasticity: Number(body?.priceElasticity),
      fixedCostPerDay: Number(body?.fixedCostPerDay),
      variableCostPerVisitor: Number(body?.variableCostPerVisitor),
    })
    saveMockWrites('pricingSettings', mockPricingSettings)
    return hit({ ...mockPricingSettings })
  }

  if (pathname === '/v1/course/caddie-fee-alignment' && method === 'POST') {
    const requested: Array<{ caddieProfileId?: unknown; expectedOwnFee?: unknown }> =
      Array.isArray(body?.items) ? body.items : []
    if (requested.length === 0) return error(400, 'choose at least one caddie to move onto their rank fee')
    const note = String(body?.note ?? '').trim()
    const results = requested.map(item => {
      const caddieProfileId = String(item.caddieProfileId ?? '')
      const profile = mockCaddies.find(candidate => candidate.id === caddieProfileId)
      if (!profile) return { caddieProfileId, outcome: 'not_found' }
      if (profile.baseFeeAmount <= 0) return { caddieProfileId, outcome: 'already_on_rank' }
      if (profile.baseFeeAmount !== Number(item.expectedOwnFee)) return { caddieProfileId, outcome: 'own_fee_changed' }
      const rankFee = mockRankFees[profile.rank.toLowerCase() as 'a' | 'b' | 'c' | 'd']
      if (rankFee <= 0) return { caddieProfileId, outcome: 'rank_unpriced' }
      mockFeeChanges.unshift({
        id: Date.now() + mockFeeChanges.length,
        caddieProfileId,
        rank: profile.rank,
        previousFee: profile.baseFeeAmount,
        newFee: 0,
        rankFee,
        currency: mockRankFees.currency,
        ...(note ? { note } : {}),
        changedAt: new Date().toISOString(),
      })
      profile.baseFeeAmount = 0
      return { caddieProfileId, outcome: 'aligned' }
    })
    saveMockWrites('caddieFeeChanges', mockFeeChanges)
    return hit({ results })
  }

  if (pathname === '/v1/course/caddie-rank-fees' && method === 'PUT') {
    const ranks = ['a', 'b', 'c', 'd'] as const
    const previous = { ...mockRankFees }
    for (const rank of ranks) {
      const amount = Number(body?.[rank])
      // The API refuses these rather than clamping, so the mock does too.
      if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) {
        return error(400, 'a round fee cannot be negative')
      }
      mockRankFees[rank] = amount
    }
    const currency = String(body?.currency ?? '').trim().toUpperCase()
    if (currency) mockRankFees.currency = currency
    saveMockWrites('caddieRankFees', mockRankFees)
    // Saving the amounts already stored leaves no entry, as the API does.
    const changedRanks = (['A', 'B', 'C', 'D'] as const)
      .filter(rank => previous[rank.toLowerCase() as 'a'] !== mockRankFees[rank.toLowerCase() as 'a'])
    if (changedRanks.length > 0 || previous.currency !== mockRankFees.currency) {
      const note = typeof body?.note === 'string' && body.note.trim() !== '' ? body.note.trim() : null
      mockRankFeeChanges.push({
        id: mockRankFeeChanges.length + 1,
        previous,
        fees: { ...mockRankFees },
        changedRanks: [...changedRanks],
        note,
        changedBy: 'mock-user',
        changedByName: 'mock-user',
        changedAt: new Date().toISOString(),
      })
      saveMockWrites('caddieRankFeeChanges', mockRankFeeChanges)
    }
    return hit({ ...mockRankFees })
  }

  if (pathname === '/v1/course/caddie-shift-rules' && method === 'PUT') {
    const weekdays = Array.isArray(body?.avoidedRestWeekdays)
      ? body.avoidedRestWeekdays.map(String).filter(day => MOCK_WEEK.includes(day as never))
      : []
    const consecutive = Number(body?.maxConsecutiveWorkDays ?? mockShiftRules.maxConsecutiveWorkDays)
    const rounds = Number(body?.maxRoundsPerDay ?? mockShiftRules.maxRoundsPerDay)
    const minRest = Number(body?.minRestDaysPerMonth ?? mockShiftRules.minRestDaysPerMonth)
    // The API refuses these rather than clamping, so the mock does too.
    if (consecutive < 1 || consecutive > MOCK_STATUTORY_MAX_CONSECUTIVE_WORK_DAYS) {
      return error(400, '連続勤務の上限は1日以上6日以下です')
    }
    if (rounds < 1 || rounds > MOCK_MAX_ROUNDS_CEILING) {
      return error(400, '1日の最大ラウンド数は1組または2組です')
    }
    if (minRest < 0 || minRest > 31) {
      return error(400, '月の最低休日数は0日以上31日以下です')
    }
    mockShiftRules.avoidedRestWeekdays = weekdays
    mockShiftRules.maxConsecutiveWorkDays = consecutive
    mockShiftRules.maxRoundsPerDay = rounds
    mockShiftRules.minRestDaysPerMonth = minRest
    mockShiftRules.unfiledRequest = body?.unfiledRequest === 'off' ? 'off' : 'working'
    saveMockWrites('shiftRules', mockShiftRules)
    return hit(mockShiftRulesDto())
  }

  // The board pushes a confirmed month to Field afterwards. There is no Field
  // here, so the mock answers "already caught up" and the loop ends on the
  // first call.
  const fieldSyncMatch = pathname.match(/^\/v1\/course\/caddie-shift-plans\/([^/]+)\/field-sync$/)
  if (fieldSyncMatch) {
    if (method === 'POST') {
      return hit({ filed: 0, withdrawn: 0, unlinkable: 0, failed: 0, remaining: 0, done: true })
    }
    return hit({ remaining: 0 })
  }

  const shiftPlanPreviewMatch = pathname.match(
    /^\/v1\/course\/caddie-shift-plans\/([^/]+)\/preview$/,
  )
  if (shiftPlanPreviewMatch && method === 'POST') {
    const yearMonth = decodeURIComponent(shiftPlanPreviewMatch[1] ?? '')
    const run = planMockMonth(yearMonth, false)
    return hit({
      summary: {
        yearMonth,
        daysWritten: run.daysWritten,
        pinnedKept: run.pinnedKept,
        unplaced: run.unplaced,
        statutoryRestDays: run.statutoryRestDays,
        overworked: run.overworked,
        deadlineWarning: null,
      },
      shifts: run.shifts,
    })
  }

  const shiftPlanMatch = pathname.match(/^\/v1\/course\/caddie-shift-plans\/([^/]+)$/)
  if (shiftPlanMatch && method === 'POST') {
    const yearMonth = decodeURIComponent(shiftPlanMatch[1] ?? '')
    const run = planMockMonth(yearMonth)
    return hit({
      yearMonth,
      daysWritten: run.daysWritten,
      pinnedKept: run.pinnedKept,
      unplaced: run.unplaced,
      statutoryRestDays: run.statutoryRestDays,
      overworked: run.overworked,
      deadlineWarning: null,
    })
  }

  const shiftDayMatch = pathname.match(/^\/v1\/course\/caddie-shifts\/([^/]+)\/([^/]+)$/)
  if (shiftDayMatch && method === 'PUT') {
    const caddieProfileId = decodeURIComponent(shiftDayMatch[1] ?? '')
    const date = decodeURIComponent(shiftDayMatch[2] ?? '')
    const isWorking = body?.isWorking !== false
    const golfCourseId = body?.golfCourseId == null ? null : String(body.golfCourseId)
    // The API refuses a course the caddie has no membership for; the mock
    // refuses it too, so the message can be seen without a backend.
    if (
      isWorking
      && golfCourseId
      && !mockMemberships(caddieProfileId).some(entry => entry.golfCourseId === golfCourseId)
    ) {
      return error(400, 'the caddie has no membership for that course')
    }
    const stored: MockShift = {
      caddieProfileId,
      date,
      golfCourseId: isWorking ? golfCourseId : null,
      isWorking,
      span: isWorking ? String(body?.span ?? 'full_day') : 'full_day',
      roundsCapacity: isWorking ? Number(body?.roundsCapacity ?? 1) : 0,
      origin: body?.pinned === true ? 'pinned' : 'edited',
      note: body?.note == null ? null : String(body.note),
      updatedBy: body?.updatedBy == null ? null : String(body.updatedBy),
      updatedAt: NOW,
    }
    storeShift(stored)
    return hit(stored)
  }

  if (pathname === '/v1/course/slot-overrides' && method === 'PUT') {
    const golfCourseId = String(body?.golfCourseId ?? '')
    const date = String(body?.date ?? TODAY)
    const teeTimes = Array.isArray(body?.teeTimes) ? (body.teeTimes as string[]) : []
    const written = teeTimes.map(teeTime => {
      const mark = {
        golfCourseId,
        date,
        teeTime,
        kind: (body?.kind === 'closed' ? 'closed' : 'special_rate') as 'closed' | 'special_rate',
        ...(body?.label ? { label: String(body.label) } : {}),
      }
      const at = mockSlotMarks.findIndex(
        entry =>
          entry.golfCourseId === golfCourseId && entry.date === date && entry.teeTime === teeTime,
      )
      if (at === -1) mockSlotMarks.push(mark)
      else mockSlotMarks[at] = mark
      return mark
    })
    saveMockWrites('slotMarks', mockSlotMarks)
    return hit(items(written.map(mark => ({ ...mark }))))
  }

  const deadlinePutMatch = pathname.match(
    /^\/v1\/course\/caddie-availability-deadlines\/([^/]+)$/,
  )
  if (deadlinePutMatch && method === 'PUT') {
    const yearMonth = deadlinePutMatch[1]
    const deadlineDate = String(body?.deadlineDate ?? '')
    mockAvailabilityDeadlines[yearMonth] = deadlineDate
    saveMockWrites('availabilityDeadlines', mockAvailabilityDeadlines)
    return hit({ yearMonth, deadlineDate })
  }

  if (pathname === '/v1/course/slot-overrides' && method === 'DELETE') {
    const golfCourseId = String(body?.golfCourseId ?? '')
    const date = String(body?.date ?? TODAY)
    const teeTimes = Array.isArray(body?.teeTimes) ? (body.teeTimes as string[]) : []
    let deleted = 0
    for (const teeTime of teeTimes) {
      const at = mockSlotMarks.findIndex(
        entry =>
          entry.golfCourseId === golfCourseId && entry.date === date && entry.teeTime === teeTime,
      )
      if (at !== -1) {
        mockSlotMarks.splice(at, 1)
        deleted += 1
      }
    }
    saveMockWrites('slotMarks', mockSlotMarks)
    return hit({ deleted })
  }

  const bookingMatch = /^\/v1\/course\/reservations\/([^/]+)$/.exec(pathname)
  if (bookingMatch && method === 'PATCH') {
    const reservation = mockTeeReservations.find(item => item.id === bookingMatch[1])
    if (!reservation) return error(404, 'Mock Field API has no such reservation')
    const customerName = String(body?.customerName ?? '').trim()
    const quantity = Number(body?.quantity)
    if (!customerName) return error(400, 'customer name is required')
    if (!Number.isInteger(quantity) || quantity <= 0) return error(400, 'quantity must be positive')
    reservation.partyName = customerName
    reservation.partySize = quantity
    mockBookings[reservation.id] = { partyName: customerName, partySize: quantity }
    saveMockWrites('bookings', mockBookings)
    return hit(null)
  }

  const planMatch = /^\/v1\/course\/reservations\/([^/]+)\/plan$/.exec(pathname)
  if (planMatch && method === 'PATCH') {
    const reservation = mockTeeReservations.find(item => item.id === planMatch[1])
    if (!reservation) return error(404, 'Mock Field API has no such reservation')
    const serviceId = String(body?.reservationServiceId ?? '')
    const product = mockProducts.find(item => item.reservationServiceId === serviceId)
    if (!product) return error(404, 'Mock Field API sells no such plan')
    if (product.golfCourseId && product.golfCourseId !== reservation.golfCourseId) {
      return error(400, 'the plan is not sold on this booking’s course')
    }
    reservation.reservationServiceId = serviceId
    reservation.durationMinutes = product.expectedDurationMinutes
    reservation.playType = product.playType === 'caddie' ? 'caddie' : 'self'
    mockPlans[reservation.id] = serviceId
    saveMockWrites('plans', mockPlans)
    return hit(null)
  }

  const partyMatch = /^\/v1\/course\/reservations\/([^/]+)\/party$/.exec(pathname)
  if (partyMatch && method === 'PATCH') {
    const reservation = mockTeeReservations.find(item => item.id === partyMatch[1])
    if (!reservation) return error(404, 'Mock Field API has no such reservation')
    const party = {
      ...(body?.competitionName ? { competitionName: String(body.competitionName) } : {}),
      ...(body?.organizer ? { organizer: String(body.organizer) } : {}),
      ...(typeof body?.groupNumber === 'number' ? { groupNumber: body.groupNumber } : {}),
      players: Array.isArray(body?.players) ? body.players : [],
      ...(body?.remarks && typeof body.remarks === 'object' && Object.keys(body.remarks).length > 0
        ? { remarks: body.remarks }
        : {}),
    }
    ;(reservation as Record<string, unknown>).party = party
    mockParties[reservation.id] = party
    saveMockWrites('parties', mockParties)
    return hit(party as Json)
  }

  if (pathname === '/v1/erp/staff' && method === 'POST') {
    const status = mockEmploymentStatus(body?.employmentStatus, body?.active)
    const registered = {
      id: `staff_${Date.now()}`,
      name: String(body?.name ?? 'New staff'),
      employmentStatus: status,
      active: status === 'active',
      employmentType: String(body?.employmentType ?? 'part_time'),
      hiredAt: body?.hiredAt == null ? null : String(body.hiredAt),
      contractEndDate: body?.contractEndDate == null ? null : String(body.contractEndDate),
      phone: body?.phone == null ? null : String(body.phone),
      email: body?.email == null ? null : String(body.email),
      attributesJson: body?.attributesJson ?? null,
    }
    mockStaff.push(registered)
    return hit({ ...registered })
  }

  const staffWriteMatch = pathname.match(/^\/v1\/erp\/staff\/([^/]+)$/)
  if (staffWriteMatch && method === 'PATCH') {
    const staffId = decodeURIComponent(staffWriteMatch[1] ?? '')
    const index = mockStaff.findIndex(item => item.id === staffId)
    if (index < 0) return error(404, `Mock staff ${staffId} was not found`)
    const current = mockStaff[index]!
    // Field merges a patch: a key left out keeps its stored value, and an
    // explicit null clears the ones that are nullable. Mirroring that here is
    // what keeps a partial request from looking destructive when it is not.
    const updated: MockStaffMember = { ...current }
    if (body?.name !== undefined) updated.name = String(body.name)
    if (body?.employmentType !== undefined) {
      updated.employmentType = String(body.employmentType)
    }
    if (body?.employmentStatus !== undefined || body?.active !== undefined) {
      updated.employmentStatus = mockEmploymentStatus(body?.employmentStatus, body?.active)
      updated.active = updated.employmentStatus === 'active'
    }
    for (const key of ['hiredAt', 'contractEndDate', 'phone', 'email'] as const) {
      if (body?.[key] !== undefined) {
        updated[key] = body[key] == null ? null : String(body[key])
      }
    }
    if (body?.attributesJson !== undefined) {
      updated.attributesJson = body.attributesJson ?? null
    }
    mockStaff[index] = updated
    return hit({ ...updated })
  }

  if (staffWriteMatch && method === 'DELETE') {
    const staffId = decodeURIComponent(staffWriteMatch[1] ?? '')
    const index = mockStaff.findIndex(item => item.id === staffId)
    // Field hides the record rather than dropping it, but from every read this
    // app makes the two are the same thing — and a second delete is a 404.
    if (index < 0) return error(404, `Mock staff ${staffId} was not found`)
    mockStaff.splice(index, 1)
    return hit(null)
  }

  if (pathname === '/v1/field/iam/users/invite' && method === 'POST') {
    const email = body?.email == null ? '' : String(body.email).trim().toLowerCase()
    if (!email) return error(400, 'email is required')
    let role: string | null
    let customPolicyIds: string[]
    if (Array.isArray(body?.policyIds)) {
      const split = splitMockPolicyIds(body.policyIds.map(String))
      if ('error' in split) return error(400, split.error)
      role = split.role
      customPolicyIds = split.customPolicyIds
    } else {
      role = IAM_ROLE_BY_REQUEST[String(body?.role ?? '')] ?? null
      if (!role) return error(400, 'either role or policyIds is required')
      customPolicyIds = Array.isArray(body?.customPolicyIds)
        ? body.customPolicyIds.map(String)
        : []
    }
    const existing = mockIamMembers.find(member => member.email === email)
    if (existing) {
      existing.role = existing.isOwner ? null : role
      if (!existing.isOwner) existing.customPolicyIds = customPolicyIds
      return hit({
        invitationSent: false,
        email,
        user: { ...existing },
        customPolicyIds,
      })
    }
    // New addresses only receive an invitation email; policies are assigned
    // after the invitee accepts, so the roster does not change yet.
    return hit({
      invitationSent: true,
      email,
      user: null,
      customPolicyIds,
    })
  }

  const iamPoliciesMatch = pathname.match(/^\/v1\/field\/iam\/users\/([^/]+)\/policies$/)
  if (iamPoliciesMatch && method === 'PUT') {
    const userId = decodeURIComponent(iamPoliciesMatch[1] ?? '')
    const member = mockIamMembers.find(entry => entry.id === userId)
    if (!member) return error(404, `Mock IAM user ${userId} was not found`)
    if (member.isOwner) {
      return error(400, 'Tenant owner access is managed by AdministratorAccess')
    }
    if (!Array.isArray(body?.policyIds)) return error(400, 'policyIds is required')
    const split = splitMockPolicyIds(body.policyIds.map(String))
    if ('error' in split) return error(400, split.error)
    member.role = split.role
    member.customPolicyIds = split.customPolicyIds
    return hit({ ...member })
  }

  const iamUserMatch = pathname.match(/^\/v1\/field\/iam\/users\/([^/]+)$/)
  if (iamUserMatch && method === 'DELETE') {
    const userId = decodeURIComponent(iamUserMatch[1] ?? '')
    const index = mockIamMembers.findIndex(entry => entry.id === userId)
    if (index < 0) return error(404, `Mock IAM user ${userId} was not found`)
    if (mockIamMembers[index]!.isOwner) {
      return error(400, 'Tenant owner access is managed by AdministratorAccess')
    }
    mockIamMembers.splice(index, 1)
    return hit(null)
  }

  if (pathname === '/v1/erp/extensions/golf-course/courses' && method === 'POST') {
    const created = {
      id: `course_${Date.now()}`,
      name: String(body?.name ?? 'New course'),
      shortName: body?.shortName == null ? '' : String(body.shortName),
      holeCount: Number(body?.holeCount ?? 18),
      timezone: String(body?.timezone ?? 'Asia/Tokyo'),
      businessHoursJson: (body?.businessHoursJson as { open: string; close: string } | undefined)
        ?? { open: '07:00', close: '17:00' },
      startIntervalMinutes: Number(body?.startIntervalMinutes ?? 8),
      isActive: body?.isActive !== false,
      createdAt: NOW,
      updatedAt: NOW,
    }
    mockCourses.push(created)
    return hit(created)
  }

  const courseMatch = pathname.match(/^\/v1\/erp\/extensions\/golf-course\/courses\/([^/]+)$/)
  if (courseMatch) {
    const courseId = decodeURIComponent(courseMatch[1] ?? '')
    const index = mockCourses.findIndex(course => course.id === courseId)
    if (index < 0) return error(404, `Mock course ${courseId} was not found`)
    if (method === 'DELETE') {
      mockCourses.splice(index, 1)
      return hit(null)
    }
    if (method === 'PUT' || method === 'PATCH') {
      const current = mockCourses[index]!
      const updated = {
        ...current,
        ...body,
        id: current.id,
        updatedAt: NOW,
      }
      mockCourses[index] = updated as typeof current
      return hit(updated)
    }
  }

  const scheduleWriteMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/courses\/([^/]+)\/schedule$/,
  )
  if (scheduleWriteMatch && method === 'PUT') {
    // The real endpoint replaces the whole week, which is what the editor warns
    // about — so the fixture has to replace it too.
    const courseId = decodeURIComponent(scheduleWriteMatch[1] ?? '')
    const incoming = Array.isArray(body?.rules) ? body.rules as Array<Record<string, unknown>> : []
    mockSchedulesByCourse[courseId] = incoming.map((rule, index) => ({
      id: `rule_${courseId}_${index}`,
      weekday: Number(rule.weekday ?? 0),
      startTime: String(rule.startTime ?? '07:00'),
      endTime: String(rule.endTime ?? '12:00'),
      capacity: Number(rule.capacity ?? 1),
      slotIntervalMinutes: Number(rule.slotIntervalMinutes ?? 8),
    }))
    // The API builds the tee times as part of the save, and answers with how
    // far the book now reaches. The fixture has to say the same, or the screen
    // cannot show what saving actually did.
    const bookableThrough = mockBookableThrough()
    return hit({
      items: mockSchedulesByCourse[courseId],
      bookableThrough,
      built: {
        created: mockGeneratedStarts(courseId, TODAY, bookableThrough),
        updated: 0,
        deactivated: 0,
        unchanged: 0,
      },
    })
  }

  if (pathname === '/v1/course/booking-horizon' && method === 'PUT') {
    const through = body?.through
    if (body?.days != null && through != null) {
      return error(400, 'send either days or through, not both')
    }
    if (typeof through === 'string') {
      const furthest = new Date(`${TODAY}T00:00:00Z`)
      furthest.setUTCDate(furthest.getUTCDate() + 399)
      if (through < TODAY || through > furthest.toISOString().slice(0, 10)) {
        return error(400, 'the last bookable date must be between today and 399 days ahead')
      }
      mockBookingHorizon = { mode: 'through', through }
      return hit(mockHorizonResponse())
    }
    const days = Number(body?.days)
    if (!Number.isInteger(days) || days < 1 || days > 399) {
      return error(400, 'booking horizon must be between 1 and 399 days')
    }
    mockBookingHorizon = { mode: 'days', days }
    return hit(mockHorizonResponse())
  }

  const generateMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/courses\/([^/]+)\/time-slots\/generate$/,
  )
  if (generateMatch && method === 'POST') {
    const courseId = decodeURIComponent(generateMatch[1] ?? '')
    return hit({
      created: mockGeneratedStarts(courseId, String(body?.from ?? TODAY), String(body?.to ?? TODAY)),
      updated: 0,
      deactivated: 0,
      unchanged: 0,
    })
  }

  const productWriteMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/reservation-products\/([^/]+)$/,
  )
  if (productWriteMatch && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    const serviceId = decodeURIComponent(productWriteMatch[1] ?? '')
    const index = mockProducts.findIndex(item => item.reservationServiceId === serviceId)
    const current = index < 0 ? null : mockProducts[index]!
    const golfCourseIds = Array.isArray(body?.golfCourseIds)
      ? (body.golfCourseIds as unknown[]).map(String)
      : body?.golfCourseId == null
        ? []
        : [String(body.golfCourseId)]
    const saved = {
      id: current?.id ?? `product_${serviceId.replace(/[^A-Za-z0-9]+/g, '_')}`,
      tenantId: TENANT_ID() || 'courseboard_id',
      extensionKey: 'golf_course',
      reservationServiceId: serviceId,
      displayName: body?.displayName == null ? null : String(body.displayName),
      golfCourseIds,
      golfCourseId: golfCourseIds.length === 1 ? golfCourseIds[0]! : null,
      playType: String(body?.playType ?? current?.playType ?? 'caddie'),
      holeCount: Number(body?.holeCount ?? current?.holeCount ?? 18),
      expectedDurationMinutes: Number(
        body?.expectedDurationMinutes ?? current?.expectedDurationMinutes ?? 240,
      ),
      createdAt: current?.createdAt ?? NOW,
      updatedAt: NOW,
    }
    if (index < 0) mockProducts.push(saved)
    else mockProducts[index] = saved
    return hit(saved)
  }

  const slotsWriteMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/reservation-products\/([^/]+)\/slots$/,
  )
  if (slotsWriteMatch && (method === 'PUT' || method === 'POST')) {
    // The real endpoint replaces the whole week, which is exactly the behaviour
    // the editor warns about — so the fixture has to replace it too.
    const serviceId = decodeURIComponent(slotsWriteMatch[1] ?? '')
    const product = mockProducts.find(item => item.reservationServiceId === serviceId)
    const incoming = Array.isArray(body?.slots) ? body.slots as Array<Record<string, unknown>> : []
    mockSlotsByService[serviceId] = incoming.map((slot, index) => ({
      id: `slot_${serviceId}_${index}`,
      golfReservationProductId: product?.id ?? `product_${serviceId}`,
      weekday: Number(slot.weekday ?? 0),
      startTime: String(slot.startTime ?? '07:00'),
      endTime: String(slot.endTime ?? '12:00'),
      maxGroups: Number(slot.maxGroups ?? 0),
      maxPlayers: Number(slot.maxPlayers ?? 0),
    }))
    return hit(items(mockSlotsByService[serviceId]))
  }

  if (pathname === '/v1/erp/extensions/golf-course/reservation-policy'
    && (method === 'PUT' || method === 'PATCH' || method === 'POST')) {
    mockReservationPolicy = {
      ...mockReservationPolicy,
      ...(body && typeof body === 'object' ? body as typeof mockReservationPolicy : {}),
      tenantId: TENANT_ID() || 'courseboard_id',
      updatedAt: NOW,
    }
    return hit({ ...mockReservationPolicy })
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-profiles' && method === 'POST') {
    const displayName = String(body?.displayName ?? 'New caddie')
    let staffId = body?.staffId == null ? '' : String(body.staffId).trim()
    let staffReferenceId = body?.staffReferenceId == null ? '' : String(body.staffReferenceId).trim()
    if (!staffId && !staffReferenceId) {
      // Being a caddie is one staff role, so course-api registers the staff
      // member a body without a link names, then links it.
      const registered: MockStaffMember = {
        id: `staff_${Date.now()}`,
        name: displayName,
        active: true,
        employmentStatus: 'active',
        employmentType: 'part_time',
        hiredAt: null,
        contractEndDate: null,
        phone: null,
        email: null,
        attributesJson: null,
      }
      mockStaff.push(registered)
      staffId = registered.id
      staffReferenceId = registered.id
    }
    const created: (typeof mockCaddies)[number] = {
      id: `caddie_${Date.now()}`,
      displayName,
      skillLevel: String(body?.skillLevel ?? 'regular'),
      rank: String(body?.rank ?? 'D'),
      baseFeeAmount: Number(body?.baseFeeAmount ?? 0),
      currency: String(body?.currency ?? 'JPY'),
      staffId: staffId || staffReferenceId,
      staffReferenceType: 'erp_staff',
      staffReferenceId: staffReferenceId || staffId,
      active: body?.active !== false,
      employmentStatus: String(body?.employmentStatus ?? 'active'),
      maxRoundsPerDay: Number(body?.maxRoundsPerDay ?? 2),
      ratingCount: 0,
      ratingAverage: 0,
      canTwoRounds: Boolean(body?.canTwoRounds),
      monthlyContractRounds: Number(body?.monthlyContractRounds ?? 14),
      desiredIncome: Number(body?.desiredIncome ?? 0),
    }
    mockCaddies.push(created)
    return hit(created)
  }

  const caddieMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/caddie-profiles\/([^/]+)$/,
  )
  if (caddieMatch && (method === 'PATCH' || method === 'PUT')) {
    const caddieId = decodeURIComponent(caddieMatch[1] ?? '')
    const index = mockCaddies.findIndex(item => item.id === caddieId)
    if (index < 0) return error(404, `Mock caddie ${caddieId} was not found`)
    const current = mockCaddies[index]!
    // Field resolves the profile's staff link on every write, so a profile
    // whose staff member has been deleted can no longer be edited at all.
    // Reproduced here because the screens that delete staff have to suspend
    // the caddie first, and a mock that quietly allowed this let that ship.
    const linkedStaffId = (current as { staffId?: string | null }).staffId
    if (linkedStaffId && !mockStaff.some(member => member.id === linkedStaffId)) {
      return error(404, 'NotFoundError: staff member not found')
    }
    const updated = { ...current, ...body, id: current.id }
    mockCaddies[index] = updated as typeof current
    return hit(updated)
  }

  if (caddieMatch && method === 'DELETE') {
    const caddieId = decodeURIComponent(caddieMatch[1] ?? '')
    const index = mockCaddies.findIndex(item => item.id === caddieId)
    // Field keeps the row and hides it, but every read this app makes treats
    // hidden as gone — and deleting a caddie twice is a 404.
    if (index < 0) return error(404, `Mock caddie ${caddieId} was not found`)
    mockCaddies.splice(index, 1)
    return hit(null)
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-assignments' && method === 'POST') {
    const reservationId = String(body?.reservationId ?? '')
    const caddieProfileId = String(body?.caddieProfileId ?? '')
    const reservation = mockTeeReservations.find(item => item.id === reservationId)
    const caddie = mockCaddies.find(item => item.id === caddieProfileId && item.active)
    if (!reservation || !caddie) return error(404, 'Reservation or caddie was not found')
    if (mockAssignments.some(item => item.reservationId === reservationId
      && ['assigned', 'in_progress', 'completed'].includes(mockAssignmentCanonicalStatus(item.status)))) {
      return error(409, 'This group already has a caddie')
    }
    const created = {
      id: `assign_local_${Date.now()}_${mockAssignments.length}`,
      caddieProfileId,
      reservationId,
      roundReference: reservation.reservationNumber,
      scheduledAt: reservation.teeTime,
      durationMinutes: reservation.durationMinutes,
      status: 'assigned',
      assignmentRole: 'primary',
      feeAmount: caddie.baseFeeAmount,
      feeCurrency: caddie.currency,
      recommendationScore: null,
      nominatedBy: null,
      notes: null,
      metadataJson: null,
    }
    mockAssignments.push(created)
    saveMockWrites('caddieAssignments', mockAssignments)
    return hit(created)
  }

  if (pathname === '/v1/course/caddie-assignments/release-day' && method === 'POST') {
    const date = String(body?.date ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      return error(400, 'Invalid date')
    }
    const releasedAssignmentIds: string[] = []
    for (const assignment of mockAssignments) {
      if (new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(assignment.scheduledAt)) !== date || assignment.status !== 'assigned' || !assignment.reservationId) continue
      assignment.status = 'cancelled'
      releasedAssignmentIds.push(assignment.id)
    }
    saveMockWrites('caddieAssignments', mockAssignments)
    return hit({ releasedAssignmentIds, failed: [] })
  }

  const assignmentMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/caddie-assignments\/([^/]+)$/,
  )
  if (assignmentMatch && (method === 'PATCH' || method === 'PUT')) {
    const assignmentId = decodeURIComponent(assignmentMatch[1] ?? '')
    const index = mockAssignments.findIndex(item => item.id === assignmentId)
    if (index < 0) return error(404, `Mock assignment ${assignmentId} was not found`)
    const current = mockAssignments[index]!
    const updated = { ...current, ...body, id: current.id }
    mockAssignments[index] = updated as typeof current
    saveMockWrites('caddieAssignments', mockAssignments)
    return hit(updated)
  }

  const membershipMatch = pathname.match(
    /^\/v1\/erp\/extensions\/golf-course\/caddie-profiles\/([^/]+)\/courses$/,
  )
  if (membershipMatch && method === 'PUT') {
    const profileId = decodeURIComponent(membershipMatch[1] ?? '')
    const courseIds = Array.isArray(body?.courseIds) ? body.courseIds.map(String) : []
    const primary = body?.primaryCourseId == null ? courseIds[0] : String(body.primaryCourseId)
    return hit(items(courseIds.map((courseId, index) => ({
      id: `membership_${profileId}_${courseId}`,
      caddieProfileId: profileId,
      golfCourseId: courseId,
      isPrimary: courseId === primary || (index === 0 && !primary),
    }))))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-availabilities'
    && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    return hit(storeAvailability(body))
  }

  if (pathname === '/v1/erp/extensions/golf-course/caddie-auto-assignments' && method === 'POST') {
    const date = String(body?.date ?? TODAY)
    const dryRun = Boolean(body?.dryRun)
    const active = mockAssignments.filter(item => item.scheduledAt.slice(0, 10) === date
      && ['assigned', 'in_progress', 'completed'].includes(mockAssignmentCanonicalStatus(item.status)))
    const pending = mockTeeReservations.filter(item => item.teeTime.slice(0, 10) === date
      && item.playType === 'caddie' && !['cancelled', 'canceled', 'no_show'].includes(item.status)
      && !active.some(assignment => assignment.reservationId === item.id))
      .sort((left, right) => left.teeTime.localeCompare(right.teeTime))
    const planned: Array<{ reservationId: string; scheduledAt: string; durationMinutes: number;
      caddieProfileId: string; caddieDisplayName: string; rationale: string[] }> = []
    const skipped: Array<{ reservationId: string; reason: string; scheduledAt: string; unavailableCaddies: Array<{ caddieProfileId: string; displayName: string; reasons: string[] }> }> = []
    const dayShifts = new Map(mockShifts.filter(shift => shift.date === date).map(shift => [shift.caddieProfileId, shift]))
    for (const round of pending) {
      const occupied = [...active, ...planned]
      const daily = (id: string) => occupied.filter(item => item.caddieProfileId === id
        && item.scheduledAt.slice(0, 10) === date)
      const start = Date.parse(round.teeTime)
      const end = start + round.durationMinutes * 60_000
      const caddie = mockCaddies.filter(item => item.active
        && ((shift) => shift?.isWorking && shift.golfCourseId === round.golfCourseId
          && daily(item.id).length < shift.roundsCapacity)(dayShifts.get(item.id))
        && daily(item.id).length < item.maxRoundsPerDay
        && !occupied.some(assignment => assignment.caddieProfileId === item.id
          && Date.parse(assignment.scheduledAt) < end
          && Date.parse(assignment.scheduledAt) + (('durationMinutes' in assignment ? assignment.durationMinutes : 270) ?? 270) * 60_000 > start))
        .sort((left, right) => daily(left.id).length - daily(right.id).length)[0]
      if (!caddie) {
        skipped.push({ reservationId: round.id, scheduledAt: round.teeTime,
          reason: mockCaddies.filter(item => item.active).every(item => daily(item.id).length >= item.maxRoundsPerDay)
            ? 'all_caddies_at_daily_limit' : 'no_caddie_available',
          unavailableCaddies: mockCaddies.filter(item => item.active).map(item => {
            const shift = dayShifts.get(item.id)
            const reasons: string[] = []
            if (!shift?.isWorking) reasons.push('outside_shift')
            if (shift?.isWorking && shift.golfCourseId !== round.golfCourseId) reasons.push('other_course')
            if (shift?.isWorking && daily(item.id).length >= shift.roundsCapacity) reasons.push('daily_limit')
            if (occupied.some(assignment => assignment.caddieProfileId === item.id
              && Date.parse(assignment.scheduledAt) < end
              && Date.parse(assignment.scheduledAt) + (('durationMinutes' in assignment ? assignment.durationMinutes : 270) ?? 270) * 60_000 > start)) reasons.push('busy')
            return { caddieProfileId: item.id, displayName: item.displayName, reasons }
          }),
        })
        continue
      }
      planned.push({ reservationId: round.id, scheduledAt: round.teeTime,
        durationMinutes: round.durationMinutes, caddieProfileId: caddie.id,
        caddieDisplayName: caddie.displayName, rationale: [] })
    }
    if (!dryRun) {
      for (const item of planned) {
        const created = resolveMockFieldApiJson('/v1/course/caddie-assignments', {
          method: 'POST', body: JSON.stringify(item),
        })
        if (created.kind !== 'hit') return created
      }
    }
    return hit({ dryRun, assigned: planned, skipped })
  }

  if (pathname === '/v1/course/weather-observations' && method === 'POST') {
    const batch = Array.isArray(body?.items)
    const inputs: Array<Record<string, unknown>> = Array.isArray(body?.items) ? body.items : [body ?? {}]
    const saved = inputs.map((input: Record<string, unknown>) => ({
      golfCourseId: String(input?.golfCourseId ?? ''),
      observedAt: String(input?.observedAt ?? ''),
      weather: String(input?.weather ?? ''),
      timezone: 'Asia/Tokyo',
    }))
    const key = `weather.${TENANT_ID()}`
    const observations = loadMockWrites<typeof saved>(key, [])
    saveMockWrites(key, [
      ...observations.filter(row => !saved.some((item: typeof row) =>
        row.golfCourseId === item.golfCourseId && row.observedAt === item.observedAt)),
      ...saved,
    ])
    return hit(batch ? items(saved) : saved[0])
  }

  if (pathname === '/v1/erp/extensions/golf-course/daily-budgets' && method === 'POST') {
    return hit({
      id: `budget_${Date.now()}`,
      golfCourseId: String(body?.golfCourseId ?? 'course_east'),
      date: String(body?.date ?? TODAY),
      targetRevenue: Number(body?.targetRevenue ?? 0),
      targetAverageSpend: Number(body?.targetAverageSpend ?? 0),
      targetCaddyAttachedRatio: Number(body?.targetCaddyAttachedRatio ?? 0),
      updatedAt: NOW,
    })
  }

  if (pathname === '/v1/erp/extensions/golf-course/daily-budgets/import' && method === 'POST') {
    return hit(items([]))
  }

  if (
    (pathname === '/v1/course/config'
      || pathname === '/v1/erp/extensions/golf_course/config'
      || pathname === '/v1/erp/extensions/golf-course/config')
    && (method === 'PATCH' || method === 'PUT' || method === 'POST')
  ) {
    return hit(null)
  }

  // Mutations beyond browse fixtures stay explicit so developers know to opt out.
  if (method !== 'GET' && method !== 'HEAD') {
    return notSupported(`${method} ${pathname}`)
  }

  return error(
    404,
    `Mock Field API has no fixture for ${method} ${pathname}. Set VITE_COURSEBOARD_MOCK_DATA=false to use a real API.`,
  )
}

export function resolveMockFieldApiJson(path: string, init?: RequestInit): MockFieldResult<Json> {
  const pathname = pathnameOf(path)
  if (!isMockFieldDataEnabled() || pathname.startsWith('/v1/course/data-imports/')) return { kind: 'disabled' }
  const method = methodOf(init)
  if (pathname === '/v1/field/client-capabilities' && method === 'GET') {
    return hit({
      actions: MOCK_CLIENT_CAPABILITY_ACTIONS,
      navigation: { otherBusinessAccess: true },
      agentDocuments: {
        invoices: { list: true, send: true },
        quotations: { list: true, send: true },
      },
      cancellationFees: { list: true, manage: true },
    })
  }
  if (pathname === '/v1/bridge/exports/objects' && method === 'GET') {
    return hit({ clientDataSupported: true, items: [{
      key: 'reservation', label: 'Reservation（予約）',
      fields: [
        { field: 'reservation_number', label: '予約番号' },
        { field: 'customer_name', label: '顧客名' },
        { field: 'starts_at', label: '開始日時' },
      ],
    }] })
  }
  if (pathname === '/v1/course/data-exports/objects' && method === 'GET') {
    return hit({ items: mockExportObjects.map(object => object.key === 'external:courseboard:reception'
      ? { ...object, fields: [...object.fields, { field: 'custom.membership_type', label: '会員区分' }, { field: 'custom.cart_required', label: 'カート希望' }] }
      : object) })
  }
  const localExport = pathname.match(/^\/v1\/course\/data-exports\/([^/]+)\/rows$/)
  if (localExport && method === 'GET') {
    const offset = Number(new URL(path, 'http://localhost').searchParams.get('offset') ?? 0)
    if (offset) return hit({ items: [], nextOffset: null })
    const row = localExport[1] === 'reception' ? {
      customer_id: 'cus_reception_1', name: '山田 太郎', name_kana: 'ヤマダ タロウ', phone: '09012345678',
      email: 'yamada@example.com', source: 'reception_sheet', 'custom.membership_type': '正会員', 'custom.cart_required': true,
    } : { yearMonth: TODAY.slice(0, 7), displayName: '佐藤 花子', feeTotal: 25000, currency: 'JPY' }
    return hit({ items: [row], nextOffset: null })
  }
  if (pathname === '/v1/bridge/exports/definitions') {
    if (method === 'GET') return hit({ items: [...mockExportDefinitions] })
    if (method === 'POST') {
      const input = parseBody(init) as Omit<ExportDefinition, 'id'>
      const definition = { ...input, id: `bxd_mock_${mockExportDefinitions.length + 1}` }
      mockExportDefinitions.push(definition)
      return hit(definition)
    }
  }
  if (method === 'GET' || method === 'HEAD') {
    const result = resolveGet(path)
    if (result === undefined) {
      return error(
        404,
        `Mock Field API has no fixture for GET ${pathnameOf(path)}. Set VITE_COURSEBOARD_MOCK_DATA=false to use a real API.`,
      )
    }
    if (result === null) {
      return error(404, `Mock Field API resource was not found: ${pathnameOf(path)}`)
    }
    return hit(result)
  }
  return resolveMutation(path, init)
}

const mockExportDefinitions: ExportDefinition[] = [{
  id: 'bxd_mock_reservations', name: '予約一覧', sourceObject: 'reservation',
  destinationType: 'csv', status: 'active',
  mapping: { fields: [
    { source: 'reservation_number', target: '予約番号', required: false, approved: true },
    { source: 'customer_name', target: '顧客名', required: false, approved: true },
  ] },
}]

export function resolveMockFieldApiText(path: string, init?: RequestInit): MockFieldResult<string> {
  if (!isMockFieldDataEnabled()) return { kind: 'disabled' }
  const pathname = pathnameOf(path)
  const method = methodOf(init)

  const exportMatch = pathname.match(/^\/v1\/bridge\/exports\/definitions\/([^/]+)\/(csv|render)$/)
  if (exportMatch && ((exportMatch[2] === 'csv' && method === 'GET') || (exportMatch[2] === 'render' && method === 'POST'))) {
    const definition = mockExportDefinitions.find(item => item.id === decodeURIComponent(exportMatch[1]!))
    if (!definition) return error(404, 'Export definition not found')
    if (definition.status !== 'active') return error(400, 'Export definition is inactive')
    const row: Record<string, unknown> = {
      reservation_number: 'RES-001', customer_name: '山田 太郎', starts_at: `${TODAY}T08:00:00+09:00`,
    }
    const rows = exportMatch[2] === 'render' ? (parseBody(init) as { rows: Record<string, unknown>[] }).rows : [row]
    const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`
    const fields = definition.mapping.fields
    return hit([
      fields.map(field => csvCell(field.target)).join(','),
      ...rows.map(item => fields.map(field => csvCell(item[field.source] == null ? '' : String(item[field.source]))).join(',')),
    ].join('\r\n') + '\r\n')
  }

  const normalized = normalizeMockPath(pathname)

  if (
    (pathname === '/v1/course/config'
      || normalized === '/v1/erp/extensions/golf_course/config'
      || normalized === '/v1/erp/extensions/golf-course/config'
      || pathname === '/v1/erp/extensions/golf_course/config')
    && (method === 'PATCH' || method === 'PUT' || method === 'POST')
  ) {
    return hit('')
  }

  if (
    (normalized === '/v1/erp/extensions/golf-course/caddie-availabilities'
      || pathname === '/v1/erp/extensions/golf-course/caddie-availabilities')
    && (method === 'POST' || method === 'PUT' || method === 'PATCH')
  ) {
    storeAvailability(parseBody(init) as Record<string, unknown> | undefined)
    return hit('')
  }

  const availabilityMatch = normalized.match(
    /^\/v1\/erp\/extensions\/golf-course\/caddie-availabilities\/([^/]+)\/([^/]+)$/,
  )
  if (availabilityMatch && (method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
    const caddieProfileId = decodeURIComponent(availabilityMatch[1] ?? '')
    const date = decodeURIComponent(availabilityMatch[2] ?? '')
    if (method === 'DELETE') {
      withdrawAvailability(caddieProfileId, date)
    } else {
      storeAvailability({
        ...(parseBody(init) as Record<string, unknown> | undefined),
        caddieProfileId,
        date,
      })
    }
    return hit('')
  }

  if (
    normalized === '/v1/erp/extensions/golf-course/daily-budgets/import'
    && method === 'POST'
  ) {
    return hit('{"items":[]}')
  }

  if (method !== 'GET') return notSupported(`${method} ${pathname}`)

  if (
    normalized === '/v1/erp/extensions/golf-course/caddie-payroll-summary/export.csv'
    || pathname === '/v1/erp/extensions/golf-course/caddie-payroll-summary/export.csv'
  ) {
    // Built from the same rows the screen shows, exactly as the API does — a
    // file that disagreed with the screen would be the bug this export exists
    // to avoid.
    const yearMonth = new URL(path, 'http://mock.local').searchParams.get('yearMonth')
      ?? TODAY.slice(0, 7)
    const header = 'yearMonth,caddieProfileId,displayName,staffId,rank,roundFee,feeOverridden,'
      + 'assignedRounds,feeTotal,currency,workedMinutes,shiftedMinutes,openClockIn,'
      + 'roundsWithoutClockIn'
    return hit([
      header,
      ...mockCaddies.map(profile => {
        const row = payrollRow(profile)
        return [
          yearMonth,
          row.caddieProfileId,
          row.displayName,
          row.staffId ?? '',
          row.rank,
          row.roundFee,
          row.feeOverridden,
          row.assignedRounds,
          row.feeTotal,
          row.currency,
          row.workedMinutes,
          row.shiftedMinutes,
          row.openClockIn,
          row.roundsWithoutClockIn,
        ].join(',')
      }),
    ].join('\n') + '\n')
  }

  if (
    normalized === '/v1/erp/extensions/golf-course/monthly-settlement/export.csv'
    || pathname === '/v1/erp/extensions/golf-course/monthly-settlement/export.csv'
  ) {
    return hit([
      'metric,value',
      'gross_amount,1280000',
      'collected_amount,1150000',
      'caddie_fees,420000',
      'outstanding_cancellation_fees,11000',
    ].join('\n'))
  }

  if (pathname.endsWith('.csv')) {
    return hit('id,name\nmock,Mock CSV\n')
  }

  return error(
    404,
    `Mock Field API has no text fixture for GET ${pathname}. Set VITE_COURSEBOARD_MOCK_DATA=false to use a real API.`,
  )
}
