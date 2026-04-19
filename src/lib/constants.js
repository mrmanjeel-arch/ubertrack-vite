// ── Financial constants ────────────────────────────────────────────────────
export const ATO_DEPR_CAP_2425  = 69674
export const ATO_DEPR_CAP_2526  = 70000
export const CENTS_PER_KM       = 0.88
export const CENTS_PER_KM_CAP   = 5000
export const CAR_EFFECTIVE_LIFE = 8
export const MEDICARE_LEVY      = 0.02
export const GST_RATE           = 0.1
export const GST_DIVISOR        = 11

export const TAX_BRACKETS = [
  { min:0,      max:18200,    base:0,     rate:0,     label:'$0 – $18,200',        rateLabel:'0%'    },
  { min:18201,  max:45000,    base:0,     rate:0.19,  label:'$18,201 – $45,000',   rateLabel:'19%'   },
  { min:45001,  max:120000,   base:5092,  rate:0.325, label:'$45,001 – $120,000',  rateLabel:'32.5%' },
  { min:120001, max:180000,   base:29467, rate:0.37,  label:'$120,001 – $180,000', rateLabel:'37%'   },
  { min:180001, max:Infinity, base:51667, rate:0.45,  label:'$180,001+',           rateLabel:'45%'   },
]

export const QUARTERS = [
  { label:'Q1', months:[6,7,8],   period:'Jul – Sep', due:'28 Oct' },
  { label:'Q2', months:[9,10,11], period:'Oct – Dec', due:'28 Feb' },
  { label:'Q3', months:[0,1,2],   period:'Jan – Mar', due:'28 Apr' },
  { label:'Q4', months:[3,4,5],   period:'Apr – Jun', due:'28 Jul' },
]

// ── Platform configurations ────────────────────────────────────────────────
export const PLATFORMS = [
  { key:'uber',       label:'Uber',        icon:'🚗', color:'#1a1a1a', type:'rideshare', gst_on_fares:true, service_fee_has_gst:true, typical_fee_pct:27.5 },
  { key:'ubereats',   label:'Uber Eats',   icon:'🍔', color:'#06C167', type:'delivery',  gst_on_fares:true, service_fee_has_gst:true, typical_fee_pct:30   },
  { key:'didi',       label:'DiDi',        icon:'🚕', color:'#FF6B00', type:'rideshare', gst_on_fares:true, service_fee_has_gst:true, typical_fee_pct:20   },
  { key:'ola',        label:'Ola',         icon:'🟢', color:'#2BAE3C', type:'rideshare', gst_on_fares:true, service_fee_has_gst:true, typical_fee_pct:20   },
  { key:'bolt',       label:'Bolt',        icon:'⚡', color:'#34D186', type:'rideshare', gst_on_fares:true, service_fee_has_gst:true, typical_fee_pct:15   },
  { key:'doordash',   label:'DoorDash',    icon:'🔴', color:'#FF3008', type:'delivery',  gst_on_fares:true, service_fee_has_gst:false, typical_fee_pct:0   },
  { key:'menulog',    label:'Menulog',     icon:'🛵', color:'#E31837', type:'delivery',  gst_on_fares:true, service_fee_has_gst:false, typical_fee_pct:0   },
  { key:'amazonflex', label:'Amazon Flex', icon:'📦', color:'#FF9900', type:'delivery',  gst_on_fares:true, service_fee_has_gst:false, typical_fee_pct:0   },
  { key:'other',      label:'Other',       icon:'💼', color:'#8892a4', type:'other',     gst_on_fares:true, service_fee_has_gst:true,  typical_fee_pct:20  },
]

export const getPlatform = key => PLATFORMS.find(p => p.key === key) || PLATFORMS.at(-1)

// ── Income GST logic ───────────────────────────────────────────────────────
// Correct ATO treatment:
// - GST owed = gross_fares / 11
// - Service fee GST = service_fee / 11  (input tax credit on BAS 1B)
// - Net GST to ATO = gstOnFares - gstOnFee
// - For income tax: taxable income = gross_fares - service_fee - other deductions
export function calcIncomeGST(entry) {
  const gross      = Number(entry.gross_fares || entry.amount || 0)
  const serviceFee = Number(entry.service_fee || 0)
  const gstOnFares = gross / GST_DIVISOR
  const gstOnFee   = serviceFee / GST_DIVISOR
  const netGSTOwed = gstOnFares - gstOnFee
  return { gstOnFares, gstOnFee, netGSTOwed, gross, serviceFee }
}

// ── Expense categories ─────────────────────────────────────────────────────
export const EXPENSE_CATS = [
  { key:'carRent',     label:'Car Rent / Lease',                       gst:true,  pct:'100',     types:['rented'],         icon:'🔑' },
  { key:'platformFee', label:'Platform Service Fee',                    gst:true,  pct:'100',     types:['owned','rented'], icon:'💸' },
  { key:'fuel',        label:'Fuel',                                   gst:true,  pct:'logbook', types:['owned','rented'], icon:'⛽' },
  { key:'tolls',       label:'Tolls',                                  gst:true,  pct:'100',     types:['owned','rented'], icon:'🛣️' },
  { key:'cleaning',    label:'Car Cleaning',                           gst:true,  pct:'logbook', types:['owned','rented'], icon:'🧹' },
  { key:'phone',       label:'Phone / Data',                           gst:true,  pct:'work',    types:['owned','rented'], icon:'📱' },
  { key:'phoneDep',    label:'Phone Depreciation',                     gst:false, pct:'work',    types:['owned','rented'], icon:'📉' },
  { key:'accessories', label:'Accessories & Supplies',                 gst:true,  pct:'100',     types:['owned','rented'], icon:'🎒' },
  { key:'cpv',         label:'CPV Licence / Accreditation',            gst:false, pct:'100',     types:['owned','rented'], icon:'🪪' },
  { key:'bgCheck',     label:'Background / Police Check',              gst:false, pct:'100',     types:['owned','rented'], icon:'🔍' },
  { key:'firstAid',    label:'First Aid Certificate',                  gst:true,  pct:'100',     types:['owned','rented'], icon:'🏥' },
  { key:'parking',     label:'Parking',                                gst:true,  pct:'100',     types:['owned','rented'], icon:'🅿️' },
  { key:'insurance',   label:'Insurance',                              gst:false, pct:'logbook', types:['owned'],          icon:'🛡️' },
  { key:'rego',        label:'Vehicle Registration',                   gst:false, pct:'logbook', types:['owned'],          icon:'📋' },
  { key:'servicing',   label:'Servicing & Repairs',                    gst:true,  pct:'logbook', types:['owned'],          icon:'🔧' },
  { key:'tyres',       label:'Tyres',                                  gst:true,  pct:'logbook', types:['owned'],          icon:'⭕' },
  { key:'carDepr',     label:'Car Depreciation',                       gst:false, pct:'logbook', types:['owned'],          icon:'📉' },
  { key:'other',       label:'Other',                                  gst:true,  pct:'100',     types:['owned','rented'], icon:'📦' },
]

export const LICENCE_TYPES = ['CPV Driver Accreditation','Commercial Passenger Vehicle Licence','Rideshare Driver Authority','Booked Transport Driver Authorisation','Working With Children Check','Police Check / Background Check','First Aid Certificate','Other']

// ── Helpers ────────────────────────────────────────────────────────────────
export const fmt      = n  => new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',minimumFractionDigits:2}).format(n||0)
export const fmtNum   = n  => new Intl.NumberFormat('en-AU',{minimumFractionDigits:0,maximumFractionDigits:1}).format(n||0)
export const today    = () => new Date().toISOString().slice(0,10)
export const lastSunday = () => { const d = new Date(); d.setDate(d.getDate()-d.getDay()); return d.toISOString().slice(0,10) }

export const calcTax = n => {
  if (n <= 0) return 0
  const b = TAX_BRACKETS.find(b => n >= b.min && n <= b.max)
  return b ? b.base + (n - (b.min - 1)) * b.rate : 0
}
export const calcDeprYear = (cost, purchaseDate, fyYear) => {
  const capped = Math.min(cost, ATO_DEPR_CAP_2425)
  const years  = fyYear - new Date(purchaseDate).getFullYear()
  if (years < 0) return 0
  const rate = 2 / CAR_EFFECTIVE_LIFE
  let val = capped
  for (let i = 0; i < years; i++) val = val * (1 - rate)
  return val * rate
}
export const getEffectiveDeduction = (expense, logbookPct, workPct = 80) => {
  const cat = EXPENSE_CATS.find(c => c.key === expense.category)
  if (!cat) return Number(expense.amount)
  if (cat.pct === '100')     return Number(expense.amount)
  if (cat.pct === 'logbook') return Number(expense.amount) * (logbookPct / 100)
  if (cat.pct === 'work')    return Number(expense.amount) * (workPct / 100)
  return Number(expense.amount)
}
export const isIOS        = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone
