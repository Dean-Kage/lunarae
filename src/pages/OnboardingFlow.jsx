import React, { useState, useCallback, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  CheckCircle, ArrowRight, ArrowLeft, Building2, FileText,
  Download, Users, Zap, Upload, Eye, X, SkipForward,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { API }     from '../config/api.js'

// ─────────────────────────────────────────────────────────────────────────────
// Token
// ─────────────────────────────────────────────────────────────────────────────
const T = {
  navy:    '#0F172A',
  indigo:  '#4F46E5',
  purple:  '#7C3AED',
  teal:    '#0EA5E9',
  green:   '#10B981',
  white:   '#FFFFFF',
  offWhite:'#F8FAFC',
  slate:   '#64748B',
  border:  '#E2E8F0',
  dim:     '#94A3B8',
  error:   '#EF4444',
}

// ─────────────────────────────────────────────────────────────────────────────
// Step definitions
// ─────────────────────────────────────────────────────────────────────────────
const STEPS = [
  {
    key:      'company_created',
    title:    'Welcome to Lunarae',
    sub:      'Your intelligent customs companion',
    icon:     Zap,
    required: true,
    auto:     true, // auto-completed on account creation — no user action
  },
  {
    key:      'profile_completed',
    title:    'Complete Your Profile',
    sub:      'ZIMRA code, TIN number, and address',
    icon:     Building2,
    required: true,
  },
  {
    key:      'first_invoice_uploaded',
    title:    'Upload an Invoice',
    sub:      'Let AI extract your line items',
    icon:     Upload,
    required: false,
  },
  {
    key:      'ai_reviewed',
    title:    'Review AI Extraction',
    sub:      'Verify HS codes and duty rates',
    icon:     Eye,
    required: false,
  },
  {
    key:      'first_boe_generated',
    title:    'Generate Your First BOE',
    sub:      'Create a Bill of Entry from an invoice',
    icon:     FileText,
    required: true,
  },
  {
    key:      'first_xml_downloaded',
    title:    'Download ASYCUDA XML',
    sub:      'Export ready for ZIMRA submission',
    icon:     Download,
    required: false,
  },
  {
    key:      'team_invited',
    title:    'Invite Your Team',
    sub:      'Add clearing agents to your workspace',
    icon:     Users,
    required: false,
  },
  {
    key:      'done',
    title:    "You're All Set",
    sub:      'Ready to clear imports like a pro',
    icon:     CheckCircle,
    required: false,
    final:    true,
  },
]

const DISMISS_KEY = 'lunarae_onboarding_v2_done'

// ─────────────────────────────────────────────────────────────────────────────
// Profile step form
// ─────────────────────────────────────────────────────────────────────────────
function ProfileStep({ user, onComplete }) {
  const [form, setForm]   = useState({ zimra_code: '', tin_number: '', physical_address: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    setError('')
    setSaving(true)
    try {
      const res = await fetch(`${API}/api/company/profile`, {
        method:      'PUT',
        credentials: 'include',
        headers:     { 'Content-Type': 'application/json' },
        body:        JSON.stringify(form),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.error || 'Could not save profile')
      }
      await fetch(`${API}/api/onboarding/profile-completed`, {
        method: 'POST', credentials: 'include',
      }).catch(() => {})
      onComplete()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={S.formGroup}>
        <label style={S.label}>ZIMRA Customs Agent Code</label>
        <input
          style={S.input}
          placeholder="e.g. CA-12345"
          value={form.zimra_code}
          onChange={set('zimra_code')}
          onFocus={e => (e.target.style.borderColor = T.indigo)}
          onBlur={e  => (e.target.style.borderColor = T.border)}
        />
        <span style={S.hint}>Your ZIMRA-issued clearing agent code</span>
      </div>

      <div style={S.formGroup}>
        <label style={S.label}>TIN Number</label>
        <input
          style={S.input}
          placeholder="e.g. 1234567890"
          value={form.tin_number}
          onChange={set('tin_number')}
          onFocus={e => (e.target.style.borderColor = T.indigo)}
          onBlur={e  => (e.target.style.borderColor = T.border)}
        />
        <span style={S.hint}>Tax Identification Number from ZIMRA</span>
      </div>

      <div style={S.formGroup}>
        <label style={S.label}>Physical Address</label>
        <textarea
          style={{ ...S.input, height: 72, resize: 'vertical' }}
          placeholder="123 Main Street, Harare, Zimbabwe"
          value={form.physical_address}
          onChange={set('physical_address')}
          onFocus={e => (e.target.style.borderColor = T.indigo)}
          onBlur={e  => (e.target.style.borderColor = T.border)}
        />
      </div>

      {error && <div style={S.errorBox}>{error}</div>}

      <button onClick={save} disabled={saving} style={S.primaryBtn}>
        {saving ? 'Saving…' : 'Save & Continue'}
        {!saving && <ArrowRight size={16} />}
      </button>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Step content panels
// ─────────────────────────────────────────────────────────────────────────────
function StepContent({ step, stepIndex, user, onNext, onSkip, onNavigate, onboardingStatus }) {
  const isDone = onboardingStatus?.steps?.find(s => s.key === step.key)?.done

  // Welcome step
  if (stepIndex === 0) return (
    <div style={{ textAlign: 'center', paddingTop: 16 }}>
      <motion.div
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 200, delay: 0.1 }}
        style={S.welcomeIconWrap}
      >
        <img src="/media/lunaraeai_logo.png" alt="Lunarae" style={{ width: 56, height: 56, objectFit: 'cover' }} />
      </motion.div>

      <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.25 }}>
        <h2 style={{ fontSize: 26, fontWeight: 800, color: T.navy, marginBottom: 8 }}>
          Welcome{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}
        </h2>
        <p style={{ fontSize: 14, color: T.slate, maxWidth: 400, margin: '0 auto 28px', lineHeight: 1.6 }}>
          Lunarae automates Zimbabwe customs declarations — from raw invoices to ASYCUDA-ready XML in minutes.
        </p>
      </motion.div>

      <motion.div
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.4 }}
        style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 32 }}
      >
        {[
          { icon: Upload,   label: 'Upload Invoice',     color: T.indigo  },
          { icon: Zap,      label: 'AI Classifies',      color: T.purple  },
          { icon: FileText, label: 'BOE Generated',      color: T.teal    },
          { icon: Download, label: 'XML for ZIMRA',      color: T.green   },
        ].map(({ icon: Icon, label, color }) => (
          <div key={label} style={{ ...S.featurePill, borderColor: color + '33', background: color + '0D' }}>
            <Icon size={14} color={color} />
            <span style={{ fontSize: 12, color, fontWeight: 600 }}>{label}</span>
          </div>
        ))}
      </motion.div>

      <motion.button
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.55 }}
        onClick={onNext}
        style={S.primaryBtn}
      >
        Get Started <ArrowRight size={16} />
      </motion.button>
    </div>
  )

  // Profile step
  if (step.key === 'profile_completed') return (
    <ProfileStep user={user} onComplete={onNext} />
  )

  // Invoice upload step
  if (step.key === 'first_invoice_uploaded') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={S.explainerCard}>
        <Upload size={20} color={T.indigo} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Upload a Commercial Invoice</div>
          <div style={{ fontSize: 12, color: T.slate, marginTop: 4, lineHeight: 1.5 }}>
            PDF or Excel files — Lunarae extracts supplier details, HS codes, and CIF values automatically.
          </div>
        </div>
      </div>
      {isDone
        ? <div style={S.doneNote}><CheckCircle size={15} color={T.green} /> Already done — invoice uploaded</div>
        : null
      }
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={() => onNavigate('boe')} style={S.primaryBtn}>
          Open BOE &amp; Upload <ArrowRight size={16} />
        </button>
        <button onClick={onSkip} style={S.ghostBtn}>
          <SkipForward size={14} /> Skip for now
        </button>
      </div>
    </div>
  )

  // AI review step
  if (step.key === 'ai_reviewed') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={S.explainerCard}>
        <Eye size={20} color={T.purple} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Review AI-Extracted Line Items</div>
          <div style={{ fontSize: 12, color: T.slate, marginTop: 4, lineHeight: 1.5 }}>
            Lunarae predicts HS codes, duty rates, and CIF values. You review and correct before generating a BOE.
          </div>
        </div>
      </div>
      <div style={S.previewTable}>
        <div style={S.previewRow}>
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: T.slate }}>HS Code</span>
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: T.slate }}>Description</span>
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: T.slate }}>Duty %</span>
        </div>
        {[['6109.10.00','Cotton T-shirts','40%'],['8471.30.00','Laptops','0%'],['2203.00.00','Beer','40%']].map(([code, desc, duty]) => (
          <div key={code} style={{ ...S.previewRow, borderTop: `1px solid ${T.border}` }}>
            <span style={{ fontFamily: 'monospace', fontSize: 11, color: T.indigo, fontWeight: 600 }}>{code}</span>
            <span style={{ fontSize: 11, color: T.navy }}>{desc}</span>
            <span style={{ fontSize: 11, color: T.slate }}>{duty}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={() => onNavigate('boe')} style={S.primaryBtn}>
          Open BOE Review <ArrowRight size={16} />
        </button>
        <button onClick={onSkip} style={S.ghostBtn}>
          <SkipForward size={14} /> Skip for now
        </button>
      </div>
    </div>
  )

  // BOE generation step
  if (step.key === 'first_boe_generated') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={S.explainerCard}>
        <FileText size={20} color={T.teal} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Generate a Bill of Entry</div>
          <div style={{ fontSize: 12, color: T.slate, marginTop: 4, lineHeight: 1.5 }}>
            Once your invoice is reviewed, Lunarae calculates all duties, VAT, excise, and surtax — and builds your complete BOE.
          </div>
        </div>
      </div>
      {isDone
        ? <div style={S.doneNote}><CheckCircle size={15} color={T.green} /> BOE already generated</div>
        : null
      }
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={() => onNavigate('boe')} style={S.primaryBtn}>
          Open BOE Generator <ArrowRight size={16} />
        </button>
        <button onClick={onSkip} style={S.ghostBtn}>
          <SkipForward size={14} /> Skip for now
        </button>
      </div>
    </div>
  )

  // XML download step
  if (step.key === 'first_xml_downloaded') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={S.explainerCard}>
        <Download size={20} color={T.green} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Export ASYCUDA XML</div>
          <div style={{ fontSize: 12, color: T.slate, marginTop: 4, lineHeight: 1.5 }}>
            Download a properly formatted ASYCUDA World XML file ready to upload to ZIMRA's portal.
          </div>
        </div>
      </div>
      {isDone
        ? <div style={S.doneNote}><CheckCircle size={15} color={T.green} /> XML already downloaded</div>
        : null
      }
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={() => onNavigate('boe')} style={S.primaryBtn}>
          Go to BOE &amp; Export <ArrowRight size={16} />
        </button>
        <button onClick={onSkip} style={S.ghostBtn}>
          <SkipForward size={14} /> Skip for now
        </button>
      </div>
    </div>
  )

  // Team invite step
  if (step.key === 'team_invited') return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={S.explainerCard}>
        <Users size={20} color={T.purple} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.navy }}>Add Your Clearing Agents</div>
          <div style={{ fontSize: 12, color: T.slate, marginTop: 4, lineHeight: 1.5 }}>
            Invite team members to collaborate on BOEs. Each agent gets their own login with role-based access.
          </div>
        </div>
      </div>
      {isDone
        ? <div style={S.doneNote}><CheckCircle size={15} color={T.green} /> Team members already invited</div>
        : null
      }
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={() => onNavigate('users')} style={S.primaryBtn}>
          Invite Team <ArrowRight size={16} />
        </button>
        <button onClick={onSkip} style={S.ghostBtn}>
          <SkipForward size={14} /> Skip for now
        </button>
      </div>
    </div>
  )

  // Done step
  if (step.final) return (
    <div style={{ textAlign: 'center', paddingTop: 8 }}>
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 16 }}
        style={S.doneCircle}
      >
        <CheckCircle size={42} color={T.green} />
      </motion.div>
      <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 }}>
        <h2 style={{ fontSize: 24, fontWeight: 800, color: T.navy, marginBottom: 8 }}>
          You're ready to clear!
        </h2>
        <p style={{ fontSize: 13, color: T.slate, maxWidth: 380, margin: '0 auto 28px', lineHeight: 1.6 }}>
          Your workspace is set up. Head to the dashboard to start processing invoices, or revisit any step from the getting-started guide.
        </p>
      </motion.div>
      <motion.button
        initial={{ y: 10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.45 }}
        onClick={onNext}
        style={{ ...S.primaryBtn, background: `linear-gradient(135deg, ${T.green}, #059669)` }}
      >
        Go to Dashboard <ArrowRight size={16} />
      </motion.button>
    </div>
  )

  return null
}

// ─────────────────────────────────────────────────────────────────────────────
// Main OnboardingFlow
// ─────────────────────────────────────────────────────────────────────────────
export default function OnboardingFlow({ onNavigate, onComplete }) {
  const { user }   = useAuth()
  const [step, setStep] = useState(0)
  const [onboardingStatus, setObStatus] = useState(null)
  const [direction, setDirection] = useState(1)

  // Fetch current onboarding status on mount
  useEffect(() => {
    fetch(`${API}/api/onboarding/status`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setObStatus(data) })
      .catch(() => {})
  }, [])

  const markStep = useCallback(async (stepKey) => {
    const routeMap = {
      'company_created':       'company-created',
      'profile_completed':     'profile-completed',
      'first_invoice_uploaded':'first-invoice',
      'ai_reviewed':           'ai-reviewed',
      'first_boe_generated':   'first-boe',
      'first_xml_downloaded':  'first-xml',
      'team_invited':          'team-invited',
    }
    const route = routeMap[stepKey]
    if (!route) return
    await fetch(`${API}/api/onboarding/${route}`, {
      method: 'POST', credentials: 'include',
    }).catch(() => {})
  }, [])

  const goNext = useCallback(async () => {
    const current = STEPS[step]
    if (current && !current.auto && !current.final) {
      await markStep(current.key)
    }
    if (step >= STEPS.length - 1) {
      localStorage.setItem(DISMISS_KEY, '1')
      onComplete?.()
      return
    }
    setDirection(1)
    setStep(s => s + 1)
  }, [step, markStep, onComplete])

  const goBack = useCallback(() => {
    if (step === 0) return
    setDirection(-1)
    setStep(s => s - 1)
  }, [step])

  const skipStep = useCallback(async () => {
    setDirection(1)
    setStep(s => s + 1)
  }, [])

  const handleNavigate = useCallback((dest) => {
    localStorage.setItem(DISMISS_KEY, '1')
    onNavigate?.(dest)
  }, [onNavigate])

  const handleClose = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, '1')
    onComplete?.()
  }, [onComplete])

  const totalRequired = STEPS.filter(s => s.required && !s.final && !s.auto).length
  const doneRequired  = onboardingStatus?.steps
    ?.filter(s => {
      const meta = STEPS.find(m => m.key === s.key)
      return meta?.required && !meta.final && !meta.auto && s.done
    }).length ?? 0
  const pct = Math.round((doneRequired / Math.max(totalRequired, 1)) * 100)

  const variants = {
    enter:   { x: direction * 48, opacity: 0 },
    center:  { x: 0,  opacity: 1 },
    exit:    { x: direction * -48, opacity: 0 },
  }

  const currentStep = STEPS[step]

  return (
    <div style={S.overlay}>
      <div style={S.modal}>
        {/* ── Header ── */}
        <div style={S.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={S.logoWrap}>
              <img src="/media/lunaraeai_logo.png" alt="Lunarae" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.white }}>Lunarae</div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Getting Started
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>
              Step {step + 1} of {STEPS.length}
            </div>
            <button onClick={handleClose} style={S.closeBtn} title="Finish later">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* ── Progress bar ── */}
        <div style={S.progressTrack}>
          <motion.div
            animate={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            style={S.progressFill}
          />
        </div>

        {/* ── Body ── */}
        <div style={S.body}>
          {/* Left: step list */}
          <div style={S.sidebar}>
            {STEPS.filter(s => !s.final).map((s, i) => {
              const isDone  = onboardingStatus?.steps?.find(ob => ob.key === s.key)?.done
              const isCurr  = step === i
              const isPast  = step > i
              const Icon    = s.icon
              return (
                <div key={s.key} style={{
                  ...S.sideStep,
                  opacity: isPast || isCurr ? 1 : 0.4,
                }}>
                  <div style={{
                    ...S.sideIcon,
                    background:   isDone ? T.green + '22' : isCurr ? T.indigo + '22' : 'transparent',
                    border:       `1px solid ${isDone ? T.green + '66' : isCurr ? T.indigo + '66' : T.border}`,
                  }}>
                    {isDone
                      ? <CheckCircle size={13} color={T.green} />
                      : <Icon size={13} color={isCurr ? T.indigo : T.dim} />
                    }
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{
                      fontSize:   11,
                      fontWeight: isCurr ? 700 : 500,
                      color:      isDone ? T.slate : isCurr ? T.navy : T.dim,
                      whiteSpace: 'nowrap',
                      overflow:   'hidden',
                      textOverflow:'ellipsis',
                    }}>
                      {s.title}
                    </div>
                    {!s.required && (
                      <div style={{ fontSize: 9, color: T.dim, letterSpacing: '0.05em', textTransform: 'uppercase', fontWeight: 600 }}>
                        optional
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Right: step content */}
          <div style={S.content}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={step}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.22, ease: 'easeInOut' }}
              >
                {/* Step heading */}
                <div style={{ marginBottom: 24 }}>
                  <div style={S.stepBadge}>
                    {React.createElement(currentStep.icon, { size: 15, color: T.indigo })}
                    <span>{currentStep.required ? 'Required' : 'Optional'}</span>
                  </div>
                  <h2 style={S.stepTitle}>{currentStep.title}</h2>
                  <p style={S.stepSub}>{currentStep.sub}</p>
                </div>

                <StepContent
                  step={currentStep}
                  stepIndex={step}
                  user={user}
                  onNext={goNext}
                  onSkip={skipStep}
                  onNavigate={handleNavigate}
                  onboardingStatus={onboardingStatus}
                />
              </motion.div>
            </AnimatePresence>

            {/* Back nav — not shown on step 0 or done */}
            {step > 0 && !currentStep.final && (
              <button onClick={goBack} style={S.backBtn}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const S = {
  overlay: {
    position:  'fixed',
    inset:     0,
    zIndex:    1000,
    background:'rgba(15,23,42,0.72)',
    backdropFilter: 'blur(6px)',
    display:   'flex',
    alignItems:'center',
    justifyContent: 'center',
    padding:   '16px',
    fontFamily:"'Inter', -apple-system, sans-serif",
  },
  modal: {
    width:         '100%',
    maxWidth:      820,
    maxHeight:     '92vh',
    background:    T.white,
    borderRadius:  20,
    boxShadow:     '0 24px 80px rgba(15,23,42,0.28)',
    overflow:      'hidden',
    display:       'flex',
    flexDirection: 'column',
  },
  header: {
    background:    `linear-gradient(135deg, ${T.navy}, #1E293B)`,
    padding:       '16px 20px',
    display:       'flex',
    alignItems:    'center',
    justifyContent:'space-between',
  },
  logoWrap: {
    width: 34, height: 34, borderRadius: 9,
    background: T.white, overflow: 'hidden', flexShrink: 0,
  },
  closeBtn: {
    background: 'rgba(255,255,255,0.1)',
    border:     '1px solid rgba(255,255,255,0.15)',
    borderRadius: 7,
    color:      'rgba(255,255,255,0.7)',
    cursor:     'pointer',
    display:    'flex',
    alignItems: 'center',
    padding:    6,
    transition: 'background 0.15s',
  },
  progressTrack: {
    height: 3,
    background: T.border,
    flexShrink: 0,
  },
  progressFill: {
    height: '100%',
    background: `linear-gradient(90deg, ${T.indigo}, ${T.purple})`,
    borderRadius: 2,
  },
  body: {
    display:  'flex',
    flex:     1,
    minHeight: 0,
    overflow: 'hidden',
  },
  sidebar: {
    width:        220,
    flexShrink:   0,
    borderRight:  `1px solid ${T.border}`,
    padding:      '20px 14px',
    display:      'flex',
    flexDirection:'column',
    gap:          4,
    overflowY:    'auto',
    background:   T.offWhite,
  },
  sideStep: {
    display:    'flex',
    alignItems: 'center',
    gap:        10,
    padding:    '7px 8px',
    borderRadius: 8,
    transition: 'opacity 0.2s',
  },
  sideIcon: {
    width:         28,
    height:        28,
    borderRadius:  7,
    display:       'flex',
    alignItems:    'center',
    justifyContent:'center',
    flexShrink:    0,
    transition:    'all 0.2s',
  },
  content: {
    flex:      1,
    padding:   '28px 32px',
    overflowY: 'auto',
    position:  'relative',
  },
  stepBadge: {
    display:    'inline-flex',
    alignItems: 'center',
    gap:        6,
    background: T.indigo + '0F',
    border:     `1px solid ${T.indigo}33`,
    borderRadius: 6,
    padding:    '3px 10px',
    fontSize:   10,
    fontWeight: 700,
    color:      T.indigo,
    letterSpacing: '0.05em',
    textTransform:'uppercase',
    marginBottom: 10,
  },
  stepTitle: {
    fontSize:   22,
    fontWeight: 800,
    color:      T.navy,
    marginBottom: 6,
    lineHeight:  1.2,
  },
  stepSub: {
    fontSize:   13,
    color:      T.slate,
    marginBottom: 0,
    lineHeight:  1.5,
  },
  formGroup: {
    display:       'flex',
    flexDirection: 'column',
    gap:           5,
  },
  label: {
    fontSize:   12,
    fontWeight: 600,
    color:      T.navy,
  },
  hint: {
    fontSize: 11,
    color:    T.dim,
  },
  input: {
    padding:      '10px 14px',
    border:       `1.5px solid ${T.border}`,
    borderRadius: 10,
    fontSize:     13,
    color:        T.navy,
    outline:      'none',
    transition:   'border-color 0.15s',
    background:   T.white,
    fontFamily:   'inherit',
    width:        '100%',
    boxSizing:    'border-box',
  },
  primaryBtn: {
    display:      'inline-flex',
    alignItems:   'center',
    gap:          8,
    background:   `linear-gradient(135deg, ${T.indigo}, ${T.purple})`,
    color:        T.white,
    border:       'none',
    borderRadius: 10,
    padding:      '11px 22px',
    fontSize:     13,
    fontWeight:   700,
    cursor:       'pointer',
    transition:   'opacity 0.15s',
    whiteSpace:   'nowrap',
  },
  ghostBtn: {
    display:      'inline-flex',
    alignItems:   'center',
    gap:          6,
    background:   'transparent',
    color:        T.slate,
    border:       `1.5px solid ${T.border}`,
    borderRadius: 10,
    padding:      '10px 18px',
    fontSize:     12,
    fontWeight:   600,
    cursor:       'pointer',
    transition:   'border-color 0.15s',
    whiteSpace:   'nowrap',
  },
  backBtn: {
    display:     'inline-flex',
    alignItems:  'center',
    gap:         6,
    position:    'absolute',
    bottom:      20,
    left:        24,
    background:  'transparent',
    border:      'none',
    color:       T.dim,
    fontSize:    12,
    cursor:      'pointer',
    padding:     '6px 10px',
    borderRadius: 6,
    transition:  'color 0.15s',
  },
  explainerCard: {
    display:      'flex',
    alignItems:   'flex-start',
    gap:          14,
    padding:      '16px 18px',
    background:   T.offWhite,
    border:       `1px solid ${T.border}`,
    borderRadius: 12,
  },
  previewTable: {
    border:       `1px solid ${T.border}`,
    borderRadius: 10,
    overflow:     'hidden',
    fontSize:     11,
  },
  previewRow: {
    display:             'grid',
    gridTemplateColumns: '1fr 2fr 1fr',
    padding:             '8px 14px',
    gap:                 12,
    alignItems:          'center',
  },
  doneNote: {
    display:      'flex',
    alignItems:   'center',
    gap:          6,
    fontSize:     12,
    color:        T.green,
    fontWeight:   600,
    background:   T.green + '0F',
    border:       `1px solid ${T.green}33`,
    borderRadius: 8,
    padding:      '8px 14px',
  },
  errorBox: {
    background:   T.error + '0F',
    border:       `1px solid ${T.error}33`,
    borderRadius: 8,
    padding:      '10px 14px',
    fontSize:     12,
    color:        T.error,
  },
  welcomeIconWrap: {
    width:         80,
    height:        80,
    borderRadius:  20,
    background:    T.white,
    border:        `2px solid ${T.border}`,
    display:       'flex',
    alignItems:    'center',
    justifyContent:'center',
    margin:        '0 auto 20px',
    boxShadow:     '0 8px 32px rgba(79,70,229,0.12)',
    overflow:      'hidden',
  },
  featurePill: {
    display:      'inline-flex',
    alignItems:   'center',
    gap:          6,
    padding:      '6px 14px',
    border:       '1px solid',
    borderRadius: 20,
  },
  doneCircle: {
    width:         96,
    height:        96,
    borderRadius:  '50%',
    background:    T.green + '14',
    border:        `2px solid ${T.green}44`,
    display:       'flex',
    alignItems:    'center',
    justifyContent:'center',
    margin:        '0 auto 20px',
  },
}
