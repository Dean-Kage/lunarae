import { useState, useEffect, useCallback, useRef } from 'react'
import { Brain, Send, X, RefreshCw, AlertTriangle, MessageSquare } from 'lucide-react'

const C = {
  bg: '#06090f', panel: 'rgba(10,18,32,0.85)', border: 'rgba(30,58,95,0.55)',
  gold: '#e9ba4c', blue: '#60a5fa', green: '#4ade80', red: '#f87171',
  muted: '#45607a', text: '#eef2f7', sub: '#8fa3bd',
}
const card    = { background: 'rgba(10,18,32,0.85)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 14, padding: 20 }
const inp     = { background: 'rgba(6,9,15,0.7)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, padding: '9px 13px', fontSize: 13, color: '#eef2f7', outline: 'none', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' }
const btnGold = { background: 'linear-gradient(135deg,#e9ba4c,#c8921a)', border: 'none', borderRadius: 9, padding: '8px 18px', fontSize: 12, fontWeight: 700, color: '#06090f', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }
const btnSec  = { background: 'rgba(10,18,32,0.85)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: 9, padding: '7px 14px', fontSize: 12, fontWeight: 600, color: '#8fa3bd', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 }

function authHeaders() {
  const t = localStorage.getItem('lunarae_auth_token')
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }
}
async function apiFetch(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

function TypingDots() {
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', padding: '2px 0' }}>
      {[0, 1, 2].map(i => (
        <span key={i} style={{
          width: 6, height: 6, borderRadius: '50%',
          background: C.sub,
          animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
        }} />
      ))}
      <style>{`@keyframes pulse { 0%,80%,100%{opacity:0.3;transform:scale(0.8)} 40%{opacity:1;transform:scale(1)} }`}</style>
    </span>
  )
}

function formatTimestamp(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function AskLunarae() {
  const [messages,     setMessages]     = useState([])
  const [input,        setInput]        = useState('')
  const [loading,      setLoading]      = useState(false)
  const [suggestions,  setSuggestions]  = useState([])
  const [toast,        setToast]        = useState(null)
  const messagesEndRef = useRef(null)
  const textareaRef    = useRef(null)

  function showToast(msg, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    apiFetch('/api/customs/intelligence/assistant/suggestions')
      .then(res => setSuggestions(res.data || []))
      .catch(() => {})
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  function handleInputChange(e) {
    setInput(e.target.value)
    // Auto-resize textarea
    const ta = textareaRef.current
    if (ta) {
      ta.style.height = 'auto'
      const lineHeight = 20
      const maxHeight = lineHeight * 3 + 18
      ta.style.height = Math.min(ta.scrollHeight, maxHeight) + 'px'
    }
  }

  async function handleSend() {
    const q = input.trim()
    if (!q || loading) return
    const userMsg = { role: 'user', content: q, ts: new Date() }
    setMessages(prev => [...prev, userMsg])
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    setLoading(true)
    try {
      const res = await apiFetch('/api/customs/intelligence/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      })
      const assistantMsg = {
        role: 'assistant',
        content: res.answer || res.data?.answer || 'No response received.',
        context_used: res.context_used ?? res.data?.context_used ?? true,
        ts: new Date(),
      }
      setMessages(prev => [...prev, assistantMsg])
    } catch (e) {
      showToast(e.message, true)
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${e.message}`, ts: new Date(), isError: true }])
    }
    setLoading(false)
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  function clearConversation() {
    setMessages([])
  }

  return (
    <div style={{ color: C.text, fontFamily: "'DM Sans', -apple-system, sans-serif" }}>
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 999, background: toast.err ? 'rgba(248,113,113,0.15)' : 'rgba(74,222,128,0.12)', border: `1px solid ${toast.err ? C.red : C.green}`, borderRadius: 10, padding: '10px 18px', fontSize: 13, color: toast.err ? C.red : C.green }}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <Brain size={18} color={C.gold} />
        <span style={{ fontSize: 16, fontWeight: 700 }}>Ask Lunarae</span>
        <div style={{ flex: 1 }} />
        {messages.length > 0 && (
          <button onClick={clearConversation} style={btnSec}><X size={12} />Clear Conversation</button>
        )}
      </div>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 20 }}>Powered by your customs knowledge base</div>

      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>
        {/* Left panel — suggestions */}
        <div style={{ width: 280, flexShrink: 0 }}>
          <div style={{ ...card }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Suggested Questions</div>
            {suggestions.length === 0 ? (
              <div style={{ fontSize: 12, color: C.muted, fontStyle: 'italic' }}>No suggestions available</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {suggestions.map((s, i) => {
                  const text = typeof s === 'string' ? s : s.question || s.text || ''
                  return (
                    <button
                      key={i}
                      onClick={() => { setInput(text); textareaRef.current?.focus() }}
                      style={{
                        background: 'rgba(6,9,15,0.5)',
                        border: '1px solid rgba(30,58,95,0.55)',
                        borderRadius: 20,
                        padding: '7px 12px',
                        fontSize: 12,
                        color: C.sub,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        textAlign: 'left',
                        lineHeight: 1.4,
                        transition: 'border-color 0.15s, color 0.15s',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = 'rgba(233,186,76,0.5)'
                        e.currentTarget.style.color = C.gold
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'rgba(30,58,95,0.55)'
                        e.currentTarget.style.color = C.sub
                      }}
                    >
                      {text}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right panel — chat */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...card, padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Messages area */}
            <div style={{ flex: 1, overflowY: 'auto', maxHeight: 500, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              {messages.length === 0 && !loading && (
                <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                  <MessageSquare size={32} color={C.muted} style={{ marginBottom: 12, opacity: 0.5 }} />
                  <div style={{ fontSize: 13, color: C.muted }}>Ask a question about Zimbabwe customs regulations, tariffs, or CBCA requirements.</div>
                </div>
              )}

              {messages.map((msg, i) => {
                const isUser = msg.role === 'user'
                return (
                  <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start', gap: 4 }}>
                    <div style={{
                      maxWidth: '80%',
                      background: isUser
                        ? 'linear-gradient(135deg,#e9ba4c,#c8921a)'
                        : msg.isError
                          ? 'rgba(248,113,113,0.08)'
                          : 'rgba(10,18,32,0.95)',
                      border: isUser
                        ? 'none'
                        : msg.isError
                          ? '1px solid rgba(248,113,113,0.25)'
                          : '1px solid rgba(30,58,95,0.55)',
                      borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      padding: '10px 14px',
                      fontSize: 13,
                      color: isUser ? '#06090f' : msg.isError ? C.red : C.text,
                      lineHeight: 1.6,
                    }}>
                      {msg.content}
                    </div>
                    {msg.context_used === false && !isUser && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(233,186,76,0.08)', border: '1px solid rgba(233,186,76,0.2)', borderRadius: 7, padding: '5px 10px', fontSize: 11, color: C.gold, maxWidth: '80%' }}>
                        <AlertTriangle size={11} />
                        Answer based on general knowledge — no matching documents found in knowledge base
                      </div>
                    )}
                    <div style={{ fontSize: 10, color: C.muted }}>{formatTimestamp(msg.ts)}</div>
                  </div>
                )
              })}

              {loading && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                  <div style={{ background: 'rgba(10,18,32,0.95)', border: '1px solid rgba(30,58,95,0.55)', borderRadius: '14px 14px 14px 4px', padding: '12px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: C.sub }}>
                      <TypingDots />
                      <span>Thinking…</span>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Divider */}
            <div style={{ borderTop: '1px solid rgba(30,58,95,0.55)' }} />

            {/* Input bar */}
            <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'flex-end', gap: 10 }}>
              <textarea
                ref={textareaRef}
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                placeholder="Ask about Zimbabwe customs regulations, HS codes, CBCA requirements…"
                rows={1}
                style={{
                  ...inp,
                  resize: 'none',
                  overflow: 'hidden',
                  lineHeight: '20px',
                  minHeight: 38,
                  maxHeight: 78,
                }}
              />
              <button
                onClick={handleSend}
                disabled={!input.trim() || loading}
                style={{
                  ...btnGold,
                  padding: '9px 14px',
                  opacity: (!input.trim() || loading) ? 0.5 : 1,
                  cursor: (!input.trim() || loading) ? 'not-allowed' : 'pointer',
                  flexShrink: 0,
                }}
              >
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
