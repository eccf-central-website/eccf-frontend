/**
 * TheLauncher — Nucleus-Style "Next Steps" & Connect Card Drawer
 *
 * 100% faithful to the First Baptist New Orleans / Nucleus "Next Steps" Card:
 * - Floating dark luxury card (bg-[#182329]) docked bottom-right
 * - Top header with Expand/Minimize toggle and "Sign In" link
 * - Centered ECCF crest and "Take your next step here!" subtitle
 * - Stacked full-width rounded buttons:
 *     1. "Connect Card" (with interactive inline slide-in form!)
 *     2. "Join A Team"
 *     3. "Registrations"
 *     4. "Weekly Podcasts"
 *     5. "Give Online"
 *     6. "or, See more next steps"
 * - In-widget Connect Card form powered by `submitFirstTimer` server action
 * - Floating bottom-right trigger button with close 'X' when open
 */

'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Maximize2,
  Minimize2,
  X,
  ChevronLeft,
  CheckCircle2,
  Loader2,
  Send,
  Heart,
  Calendar,
  Radio,
  Footprints,
  BookOpen,
} from 'lucide-react'
import { submitFirstTimer } from '@/app/actions/intake-actions'
import TurnstileWidget from '@/components/forms/TurnstileWidget'

type ViewMode = 'menu' | 'connect-card' | 'more-steps'

export default function TheLauncher() {
  const [isOpen, setIsOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [view, setView] = useState<ViewMode>('menu')
  const [formLoading, setFormLoading] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0)
  const [connectArmed, setConnectArmed] = useState(false)
  const [formStatus, setFormStatus] = useState<{ success?: boolean; error?: string } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Reset view when opened/closed
  useEffect(() => {
    if (!isOpen) {
      setView('menu')
      setFormStatus(null)
      setIsExpanded(false)
    }
  }, [isOpen])

  // Close on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  // Close on Escape
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  /** Reveal the bot check only once the required connect-card fields are filled. */
  function handleConnectInput(e: React.FormEvent<HTMLFormElement>) {
    if (connectArmed) return
    const data = new FormData(e.currentTarget)
    const first = String(data.get('firstName') ?? '').trim()
    const last = String(data.get('lastName') ?? '').trim()
    const phone = String(data.get('phoneNumber') ?? '').trim()
    if (first && last && phone.length >= 7) setConnectArmed(true)
  }

  async function handleConnectSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFormLoading(true)
    setFormStatus(null)

    const formData = new FormData(e.currentTarget)
    formData.set('turnstileToken', turnstileToken)
    try {
      const res = await submitFirstTimer(formData)
      setFormStatus(res)
      if (res.success) {
        ;(e.target as HTMLFormElement).reset()
        setTurnstileToken('')
        setTurnstileResetSignal((signal) => signal + 1)
        setConnectArmed(false)
      }
    } catch {
      setFormStatus({ success: false, error: 'Connection failed. Please try again.' })
    } finally {
      setFormLoading(false)
    }
  }

  return (
    <div ref={menuRef} className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 select-none">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 20 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className={
              isExpanded
                ? 'fixed inset-0 z-[100] w-screen h-screen rounded-none bg-[#182329] text-white flex flex-col overflow-y-auto no-scrollbar transition-all duration-300'
                : 'fixed bottom-20 left-4 right-4 sm:left-auto sm:right-0 sm:absolute w-auto sm:w-[370px] h-[560px] max-h-[80vh] rounded-[28px] bg-[#182329] text-white border border-white/10 shadow-2xl shadow-black/70 flex flex-col overflow-hidden transition-all duration-300'
            }
          >
            {/* ========================================================== */}
            {/* TOP BAR: Maximize & Close (Fixed to Outer Edges)           */}
            {/* ========================================================== */}
            <div
              className={`flex items-center justify-between text-slate-400 w-full shrink-0 ${
                isExpanded ? 'px-6 sm:px-10 lg:px-12 pt-6 pb-2' : 'px-6 pt-5 pb-2'
              }`}
            >
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                className="hover:text-white transition-colors p-2 rounded-xl bg-white/5 hover:bg-white/10 flex items-center gap-2 text-xs sm:text-sm font-bold"
                aria-label={isExpanded ? 'Minimize' : 'Maximize to fill screen'}
                title={isExpanded ? 'Minimize' : 'Fill Screen'}
              >
                {isExpanded ? (
                  <>
                    <Minimize2 className="h-5 w-5 shrink-0" />
                    <span>Minimize</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-4 w-4 shrink-0" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-2 text-slate-300 hover:text-white transition-colors rounded-xl bg-white/5 hover:bg-white/10"
                aria-label="Close"
              >
                <X className={isExpanded ? 'h-6 w-6' : 'h-5 w-5'} />
              </button>
            </div>

            {/* ========================================================== */}
            {/* CARD CONTENT AREA (Scrollable)                            */}
            {/* ========================================================== */}
            <div
              className={`flex-1 flex flex-col justify-between w-full ${
                isExpanded
                  ? 'max-w-2xl mx-auto my-auto py-6 sm:py-8 overflow-y-visible px-4 sm:px-6'
                  : 'overflow-y-auto px-6 py-4 no-scrollbar'
              }`}
            >
              
              {/* ---------------------------------------------------- */}
              {/* VIEW: MAIN NEXT STEPS MENU                           */}
              {/* ---------------------------------------------------- */}
              {view === 'menu' && (
                <div className="flex flex-col flex-1 justify-between">
                  {/* Brand Header */}
                  <div className={`text-center ${isExpanded ? 'pt-2 pb-8' : 'pt-2 pb-5'}`}>
                    <div className={`mx-auto mb-3 flex items-center justify-center ${isExpanded ? 'h-20 w-20' : 'h-14 w-14'}`}>
                      <Image
                        src="/logos/ECCF LOGO.png"
                        alt="ECCF Logo"
                        width={isExpanded ? 76 : 52}
                        height={isExpanded ? 76 : 52}
                        className="object-contain"
                      />
                    </div>
                    <h3 className={`font-heading font-bold tracking-tight text-white leading-snug mx-auto ${
                      isExpanded
                        ? 'text-2xl sm:text-3xl lg:text-4xl max-w-xl'
                        : 'text-lg sm:text-xl max-w-[300px]'
                    }`}>
                      ESUI Christian Campus Fellowship
                    </h3>
                    <p className={`font-black uppercase tracking-wider text-sky-400 mt-2 ${
                      isExpanded ? 'text-sm sm:text-base' : 'text-xs'
                    }`}>
                      ECCF
                    </p>
                    <p className={`text-slate-200 font-medium mt-1.5 ${
                      isExpanded ? 'text-base sm:text-lg' : 'text-xs sm:text-sm text-slate-300'
                    }`}>
                      Take your next step here!
                    </p>
                  </div>

                  {/* Nucleus Stacked Pill Action Buttons — Big, Bold, Legible */}
                  <div className={`space-y-3 my-auto w-full ${isExpanded ? 'space-y-4' : 'space-y-3'}`}>
                    {/* 1. CONNECT CARD (Interactive Form Slide-in) */}
                    <button
                      type="button"
                      onClick={() => setView('connect-card')}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md flex items-center justify-center gap-3 group ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      <span>Connect Card</span>
                      <span className={`font-bold px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/30 ${
                        isExpanded ? 'text-sm' : 'text-xs'
                      }`}>
                        New
                      </span>
                    </button>

                    {/* 2. JOIN A TEAM / WORKERS */}
                    <Link
                      href="/connect"
                      onClick={() => setIsOpen(false)}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md block ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      Join Fellowship & Teams
                    </Link>

                    {/* 3. REGISTRATIONS & EVENTS */}
                    <Link
                      href="/updates"
                      onClick={() => setIsOpen(false)}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md block ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      Registrations & Events
                    </Link>

                    {/* 4. WEEKLY PODCASTS / BULLETINS */}
                    <Link
                      href="/sermons"
                      onClick={() => setIsOpen(false)}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md block ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      Weekly Podcasts & Messages
                    </Link>

                    {/* 5. ACADEMIC RESOURCES */}
                    <Link
                      href="/resources"
                      onClick={() => setIsOpen(false)}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md block ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      Past Questions &amp; Resources
                    </Link>

                    {/* 6. GIVE ONLINE */}
                    <Link
                      href="/#giving"
                      onClick={() => setIsOpen(false)}
                      className={`w-full rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/10 text-center font-bold text-white transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] shadow-md block ${
                        isExpanded ? 'py-5 px-8 text-xl sm:text-2xl' : 'py-4 px-6 text-base sm:text-lg'
                      }`}
                    >
                      Give Online
                    </Link>

                    {/* 6. SEE MORE NEXT STEPS */}
                    <button
                      type="button"
                      onClick={() => setView('more-steps')}
                      className={`w-full text-center font-bold text-slate-300 hover:text-white transition-colors ${
                        isExpanded ? 'py-4 text-base sm:text-lg' : 'py-3 text-sm font-semibold'
                      }`}
                    >
                      or, See more next steps
                    </button>
                  </div>
                </div>
              )}


              {/* ---------------------------------------------------- */}
              {/* VIEW: INLINE CONNECT CARD FORM                       */}
              {/* ---------------------------------------------------- */}
              {view === 'connect-card' && (
                <div className="flex flex-col flex-1 py-1">
                  <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
                    <button
                      type="button"
                      onClick={() => setView('menu')}
                      className="flex items-center gap-1 text-xs font-bold text-slate-300 hover:text-white"
                    >
                      <ChevronLeft className="h-4 w-4 shrink-0" />
                      Back
                    </button>
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      Connect Card
                    </span>
                  </div>

                  {formStatus?.success ? (
                    <div className="my-auto py-8 text-center">
                      <div className="h-12 w-12 shrink-0 rounded-full bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center mb-3">
                        <CheckCircle2 className="h-6 w-6 shrink-0" />
                      </div>
                      <h4 className="font-bold text-base text-white mb-1">
                        Welcome to the Family!
                      </h4>
                      <p className="text-xs text-slate-300 leading-relaxed px-4">
                        Thank you for filling our Connect Card. Our leadership team will reach out with warm fellowship!
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setFormStatus(null)
                          setView('menu')
                        }}
                        className="mt-6 inline-flex rounded-full bg-[#0095ff] px-6 py-2 text-xs font-bold text-white hover:bg-[#0080e0]"
                      >
                        Return to Next Steps
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleConnectSubmit} onInput={handleConnectInput} className="space-y-3 my-auto">
                      <p className="text-xs text-slate-300">
                        First time at ECCF, or visiting campus? Let us connect with you!
                      </p>

                      {formStatus?.error && (
                        <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-200 text-xs">
                          {formStatus.error}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          name="firstName"
                          type="text"
                          required
                          placeholder="First Name *"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                        <input
                          name="lastName"
                          type="text"
                          required
                          placeholder="Last Name *"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      <div>
                        <input
                          name="phoneNumber"
                          type="tel"
                          required
                          placeholder="WhatsApp Phone Number *"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          name="department"
                          type="text"
                          placeholder="Department"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                        <input
                          name="level"
                          type="text"
                          placeholder="Level"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          name="hall"
                          type="text"
                          placeholder="Hostel / Hall"
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                        <input
                          name="roomNumber"
                          type="text"
                          placeholder="Room No."
                          className="w-full rounded-xl bg-[#233138] border border-white/10 px-3.5 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      {connectArmed && (
                        <TurnstileWidget
                          onToken={setTurnstileToken}
                          resetSignal={turnstileResetSignal}
                          theme="dark"
                        />
                      )}

                      <button
                        type="submit"
                        disabled={formLoading}
                        className="w-full py-3 rounded-2xl bg-[#0095ff] hover:bg-[#0080e0] font-bold text-white text-xs tracking-wide transition-all duration-200 flex items-center justify-center gap-2 mt-4 disabled:opacity-50"
                      >
                        {formLoading ? (
                          <>
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                            Connecting...
                          </>
                        ) : (
                          <>
                            <Send className="h-3.5 w-3.5 shrink-0" />
                            Submit Connect Card
                          </>
                        )}
                      </button>

                      <p className="text-[10px] text-center text-slate-400 pt-1">
                        Need welfare or prayer?{' '}
                        <Link
                          href="/connect"
                          onClick={() => setIsOpen(false)}
                          className="text-sky-400 underline"
                        >
                          Open Full Connect Page
                        </Link>
                      </p>
                    </form>
                  )}
                </div>
              )}

              {/* ---------------------------------------------------- */}
              {/* VIEW: MORE NEXT STEPS                                */}
              {/* ---------------------------------------------------- */}
              {view === 'more-steps' && (
                <div className="flex flex-col flex-1 py-1">
                  <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
                    <button
                      type="button"
                      onClick={() => setView('menu')}
                      className="flex items-center gap-1.5 text-sm font-bold text-slate-300 hover:text-white"
                    >
                      <ChevronLeft className="h-4 w-4 shrink-0" />
                      Back
                    </button>
                    <span className="text-sm font-bold uppercase tracking-wider text-sky-400">
                      All Next Steps
                    </span>
                  </div>

                  <div className="space-y-3 my-auto">
                    <Link
                      href="/#visit"
                      onClick={() => setIsOpen(false)}
                      className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/5 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <Calendar className="h-5 w-5 text-sky-400 shrink-0" />
                        <span className="text-sm sm:text-base font-bold text-white">Plan A Visit</span>
                      </div>
                      <span className="text-xs text-slate-300 font-medium">Sundays 8am</span>
                    </Link>

                    <Link
                      href="/connect"
                      onClick={() => setIsOpen(false)}
                      className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/5 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <Heart className="h-5 w-5 text-rose-400 shrink-0" />
                        <span className="text-sm sm:text-base font-bold text-white">Prayer & Welfare Request</span>
                      </div>
                      <span className="text-xs text-slate-300 font-medium">We Care</span>
                    </Link>

                    <Link
                      href="/sermons"
                      onClick={() => setIsOpen(false)}
                      className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/5 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <Radio className="h-5 w-5 text-emerald-400 shrink-0" />
                        <span className="text-sm sm:text-base font-bold text-white">Spotify & YouTube Podcasts</span>
                      </div>
                      <span className="text-xs text-slate-300 font-medium">Audio/Video</span>
                    </Link>

                    <Link
                      href="/resources"
                      onClick={() => setIsOpen(false)}
                      className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-[#233138] hover:bg-[#2b3c45] border border-white/5 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <BookOpen className="h-5 w-5 text-sky-400 shrink-0" />
                        <span className="text-sm sm:text-base font-bold text-white">Academic Resources Vault</span>
                      </div>
                      <span className="text-xs text-slate-300 font-medium">Past Questions</span>
                    </Link>
                  </div>
                </div>
              )}



            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================== */}
      {/* FLOATING ACTION TRIGGER BUTTON (Bottom-Right)              */}
      {/* Closed: Feet icon that smoothly expands to "Next Steps"    */}
      {/* Open: Circular close 'X' button                           */}
      {/* ========================================================== */}
      <motion.button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        aria-label={isOpen ? 'Close Next Steps' : 'Open Next Steps'}
        aria-expanded={isOpen}
        className={
          isOpen
            ? 'h-12 w-12 rounded-full bg-[#182329] border border-white/20 text-white flex items-center justify-center shadow-2xl shadow-black/60 hover:bg-[#22323a] transition-all'
            : 'group relative h-12 rounded-full bg-[#0095ff] hover:bg-[#0080e0] text-white flex items-center justify-center shadow-xl shadow-sky-500/35 border border-white/20 transition-all duration-300 px-3'
        }
      >
        {isOpen ? (
          <X className="h-6 w-6 shrink-0 text-white" />
        ) : (
          <div className="flex items-center transition-all duration-300">
            <Footprints className="h-6 w-6 text-white shrink-0" />
            <span className="max-w-0 opacity-0 group-hover:max-w-[120px] group-hover:opacity-100 group-hover:ml-2 overflow-hidden whitespace-nowrap text-sm font-bold tracking-wide transition-all duration-300 ease-out">
              Next Steps
            </span>
          </div>
        )}
      </motion.button>
    </div>
  )
}
