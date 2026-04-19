// ── Financial constants ────────────────────────────────────────────────────
export const ATO_DEPR_CAP_2425 = 69674        // Luxury car cost limit FY 2024-25
export const ATO_DEPR_CAP_2526 = 70000        // FY 2025-26 estimate
export const CENTS_PER_KM      = 0.88         // 2024-25 rate
export const CENTS_PER_KM_CAP  = 5000         // Max km for cents-per-km method
export const CAR_EFFECTIVE_LIFE = 8           // ATO effective life for cars (years)
export const MEDICARE_LEVY     = 0.02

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

// ── Expense categories ─────────────────────────────────────────────────────
// gst: has GST credit on BAS
// pct: which % applies (100=always full, logbook=use logbook %, work=work-use %)
// owner/renter: which vehicle type sees this category
export const EXPENSE_CATS = [
  // Renter categories
  { key:'carRent',      label:'Car Rent / Lease',          gst:true,  pct:'100',     types:['rented'],        icon:'🔑' },
  // Both
  { key:'fuel',         label:'Fuel',                      gst:true,  pct:'logbook', types:['owned','rented'], icon:'⛽' },
  { key:'tolls',        label:'Tolls',                     gst:true,  pct:'100',     types:['owned','rented'], icon:'🛣️' },
  { key:'cleaning',     label:'Car Cleaning',              gst:true,  pct:'logbook', types:['owned','rented'], icon:'🧹' },
  { key:'phone',        label:'Phone / Data',              gst:true,  pct:'work',    types:['owned','rented'], icon:'📱' },
  { key:'phoneDep',     label:'Phone Depreciation',        gst:false, pct:'work',    types:['owned','rented'], icon:'📉' },
  { key:'accessories',  label:'Accessories & Supplies',    gst:true,  pct:'100',     types:['owned','rented'], icon:'🎒' },
  { key:'cpv',          label:'CPV Licence / Accreditation',gst:false,pct:'100',     types:['owned','rented'], icon:'🪪' },
  { key:'bgCheck',      label:'Background / Police Check', gst:false, pct:'100',     types:['owned','rented'], icon:'🔍' },
  { key:'firstAid',     label:'First Aid Certificate',     gst:true,  pct:'100',     types:['owned','rented'], icon:'🏥' },
  { key:'parking',      label:'Parking',                   gst:true,  pct:'100',     types:['owned','rented'], icon:'🅿️' },
  // Owner only
  { key:'insurance',    label:'Insurance',                 gst:false, pct:'logbook', types:['owned'],          icon:'🛡️' },
  { key:'rego',         label:'Vehicle Registration',      gst:false, pct:'logbook', types:['owned'],          icon:'📋' },
  { key:'servicing',    label:'Servicing & Repairs',       gst:true,  pct:'logbook', types:['owned'],          icon:'🔧' },
  { key:'tyres',        label:'Tyres',                     gst:true,  pct:'logbook', types:['owned'],          icon:'⭕' },
  { key:'carDepr',      label:'Car Depreciation',          gst:false, pct:'logbook', types:['owned'],          icon:'📉' },
  { key:'other',        label:'Other',                     gst:true,  pct:'100',     types:['owned','rented'], icon:'📦' },
]

export const PLATFORMS = [
  { key:'uber',      label:'Uber' },
  { key:'didi',      label:'DiDi' },
  { key:'ola',       label:'Ola' },
  { key:'bolt',      label:'Bolt' },
  { key:'doordash',  label:'DoorDash' },
  { key:'menulog',   label:'Menulog' },
  { key:'other',     label:'Other' },
]

export const LICENCE_TYPES = [
  'CPV Driver Accreditation',
  'Commercial Passenger Vehicle Licence',
  'Rideshare Driver Authority',
  'Booked Transport Driver Authorisation',
  'Working With Children Check',
  'Police Check / Background Check',
  'First Aid Certificate',
  'Other',
]

// ── Helpers ────────────────────────────────────────────────────────────────
export const fmt = n => new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',minimumFractionDigits:2}).format(n||0)
export const fmtNum = n => new Intl.NumberFormat('en-AU',{minimumFractionDigits:0,maximumFractionDigits:1}).format(n||0)
export const today = () => new Date().toISOString().slice(0,10)

export const calcTax = n => {
  if (n <= 0) return 0
  const b = TAX_BRACKETS.find(b => n >= b.min && n <= b.max)
  return b ? b.base + (n - (b.min - 1)) * b.rate : 0
}

// ATO diminishing value depreciation
export const calcDeprYear = (cost, purchaseDate, fyYear) => {
  const cappedCost = Math.min(cost, ATO_DEPR_CAP_2425)
  const purchaseYear = new Date(purchaseDate).getFullYear()
  const yearsOwned = fyYear - purchaseYear
  if (yearsOwned < 0) return 0
  const rate = (2 / CAR_EFFECTIVE_LIFE) // diminishing value = 150%/8 = 18.75% but capped to 200%/8=25%
  let val = cappedCost
  for (let i = 0; i < yearsOwned; i++) val = val * (1 - rate)
  return val * rate // depreciation for this year
}

export const getEffectiveDeduction = (expense, logbookPct, workPct = 80) => {
  const cat = EXPENSE_CATS.find(c => c.key === expense.category)
  if (!cat) return Number(expense.amount)
  if (cat.pct === '100') return Number(expense.amount)
  if (cat.pct === 'logbook') return Number(expense.amount) * (logbookPct / 100)
  if (cat.pct === 'work') return Number(expense.amount) * (workPct / 100)
  return Number(expense.amount)
}

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone
