'use client'

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { ArrowLeft, Send, Loader2, MessageCircle, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TrainerMessage {
  id: string
  senderId: string
  body: string
  readAt: string | null
  createdAt: string
}

export default function TrainerMessagesPage() {
  const [recentMsgs, setRecentMsgs]   = useState<TrainerMessage[]>([])
  const [olderMsgs, setOlderMsgs]     = useState<TrainerMessage[]>([])
  const [hasMore, setHasMore]         = useState(false)
  const [myId, setMyId]               = useState<string | null>(null)
  const [input, setInput]             = useState('')
  const [sending, setSending]         = useState(false)
  const [loading, setLoading]         = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [noTrainer, setNoTrainer]     = useState(false)

  const bottomRef           = useRef<HTMLDivElement>(null)
  const listRef             = useRef<HTMLDivElement>(null)
  const inputRef            = useRef<HTMLTextAreaElement>(null)
  const prevScrollHeightRef = useRef(0)
  const shouldScrollRef     = useRef(false)
  const hasLoadedRef        = useRef(false)
  const allMessagesRef      = useRef<TrainerMessage[]>([])
  const myIdRef             = useRef<string | null>(null)
  // IDs of incoming messages that have entered the scroll container's visible area
  const seenMsgIdsRef       = useRef<Set<string>>(new Set())
  const observerRef         = useRef<IntersectionObserver | null>(null)
  const ackTimerRef         = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ackRetryTimerRef    = useRef<ReturnType<typeof setTimeout> | null>(null)

  const allMessages = useMemo(() => {
    const recentIds = new Set(recentMsgs.map(m => m.id))
    return [...olderMsgs.filter(m => !recentIds.has(m.id)), ...recentMsgs]
  }, [olderMsgs, recentMsgs])

  allMessagesRef.current = allMessages
  myIdRef.current = myId

  const isNearBottom = useCallback(() => {
    const list = listRef.current
    if (!list) return true
    return list.scrollHeight - list.scrollTop - list.clientHeight < 150
  }, [])

  // Only marks messages that have actually entered the visible scroll area
  const ack = useCallback(async () => {
    const all = allMessagesRef.current
    const me = myIdRef.current
    if (!me || document.visibilityState === 'hidden') return
    const unread = all.filter(m =>
      m.senderId !== me &&
      m.readAt === null &&
      seenMsgIdsRef.current.has(m.id),
    )
    if (unread.length === 0) return
    const r = await fetch('/api/training/messages/ack', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ messageIds: unread.map(m => m.id) }),
    })
    if (!r.ok) {
      // IDs remain in seenMsgIdsRef; retry once after 5s
      if (ackRetryTimerRef.current) clearTimeout(ackRetryTimerRef.current)
      ackRetryTimerRef.current = setTimeout(() => void ack(), 5_000)
      return
    }
    if (ackRetryTimerRef.current) { clearTimeout(ackRetryTimerRef.current); ackRetryTimerRef.current = null }
    const readAt = new Date().toISOString()
    const ackedIds = new Set(unread.map(m => m.id))
    for (const id of ackedIds) seenMsgIdsRef.current.delete(id)
    setRecentMsgs(prev => prev.map(m => ackedIds.has(m.id) ? { ...m, readAt } : m))
    setOlderMsgs(prev => prev.map(m => ackedIds.has(m.id) ? { ...m, readAt } : m))
  }, [])

  // Debounced wrapper — batches multiple bubbles entering the viewport at once
  const triggerAck = useCallback(() => {
    if (ackTimerRef.current) clearTimeout(ackTimerRef.current)
    ackTimerRef.current = setTimeout(() => void ack(), 300)
  }, [ack])

  const fetchLatest = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    const r = await fetch('/api/training/messages')
    if (r.status === 404) { setNoTrainer(true); setLoading(false); return }
    if (!r.ok) { setLoading(false); return }
    const d = await r.json() as { messages: TrainerMessage[]; myId: string; hasMore: boolean }
    setRecentMsgs(d.messages)
    setHasMore(d.hasMore)
    setMyId(d.myId)
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true
      shouldScrollRef.current = true
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void fetchLatest()
    const timer = setInterval(() => void fetchLatest(), 10_000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchLatest()
        triggerAck()  // flush messages already seen before the tab went hidden
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', handleVisibility) }
  }, [fetchLatest, triggerAck])

  // Set up IntersectionObserver with the scroll container as root so only
  // messages visible inside the list panel count — not the full viewport.
  // Declared before the observe-elements effect so it always runs first.
  useEffect(() => {
    if (loading || !listRef.current) return
    const el = listRef.current
    const observer = new IntersectionObserver(
      (entries) => {
        if (document.visibilityState === 'hidden') return
        let changed = false
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = (entry.target as HTMLElement).dataset.msgId
            if (id) { seenMsgIdsRef.current.add(id); changed = true }
            observer.unobserve(entry.target)
          }
        }
        if (changed) triggerAck()
      },
      // threshold: 0 so messages taller than the scroll container still ack
      // when any part enters the visible area
      { threshold: 0, root: el },
    )
    observerRef.current = observer
    return () => { observer.disconnect(); observerRef.current = null }
  }, [loading, triggerAck])

  // After every allMessages update, queue unread incoming bubbles for observation.
  // IntersectionObserver ignores duplicate observe() calls, so re-queuing is safe.
  // This effect runs after the observer-setup effect (declared below it) on the
  // same render, ensuring observerRef.current is always populated first.
  useEffect(() => {
    if (!observerRef.current || !listRef.current) return
    listRef.current.querySelectorAll<HTMLElement>('[data-msg-id]').forEach(el => {
      observerRef.current!.observe(el)
    })
  }, [allMessages])

  // Smart scroll: auto-scroll only when near bottom or after send
  useEffect(() => {
    if (!loading) {
      const nearBottom = isNearBottom()
      const forced = shouldScrollRef.current
      if (forced || nearBottom) {
        bottomRef.current?.scrollIntoView({ behavior: forced ? 'instant' : 'smooth' })
        shouldScrollRef.current = false
      }
    }
  }, [recentMsgs, loading, isNearBottom])

  // Restore scroll position when older messages are prepended
  useLayoutEffect(() => {
    if (prevScrollHeightRef.current > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight - prevScrollHeightRef.current
      prevScrollHeightRef.current = 0
    }
  }, [olderMsgs])

  // Cancel pending ack timers on unmount
  useEffect(() => {
    return () => {
      if (ackTimerRef.current) clearTimeout(ackTimerRef.current)
      if (ackRetryTimerRef.current) clearTimeout(ackRetryTimerRef.current)
    }
  }, [])

  const loadOlder = async () => {
    const oldest = allMessages[0]
    if (!oldest || loadingMore) return
    setLoadingMore(true)
    prevScrollHeightRef.current = listRef.current?.scrollHeight ?? 0
    const r = await fetch(`/api/training/messages?before=${encodeURIComponent(oldest.createdAt)}`)
    if (r.ok) {
      const d = await r.json() as { messages: TrainerMessage[]; myId: string; hasMore: boolean }
      if (d.messages.length > 0) setOlderMsgs(prev => [...d.messages, ...prev])
      setHasMore(d.hasMore)
    }
    setLoadingMore(false)
  }

  const handleSend = async () => {
    const text = input.trim()
    if (!text || sending) return
    setSending(true)
    setInput('')
    const r = await fetch('/api/training/messages', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ body: text }),
    })
    if (r.ok) {
      shouldScrollRef.current = true
      await fetchLatest()
      triggerAck()  // flush any already-seen unacked messages
    }
    setSending(false)
    inputRef.current?.focus()
  }

  if (loading) return (
    <div className="flex justify-center py-20">
      <Loader2 className="size-6 animate-spin text-zinc-400" />
    </div>
  )

  if (noTrainer) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <div className="mb-4 flex justify-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-800">
          <MessageCircle className="size-6 text-zinc-400" />
        </div>
      </div>
      <p className="font-semibold text-zinc-900 dark:text-white mb-1">No active trainer</p>
      <p className="text-sm text-zinc-400 mb-4">You don&apos;t have an active trainer relationship yet.</p>
      <Link href="/training" className="text-sm text-emerald-600 hover:underline">Back to Training</Link>
    </div>
  )

  const lastOutgoingIdx = allMessages.reduce(
    (last, msg, idx) => (myId !== null && msg.senderId === myId ? idx : last),
    -1,
  )

  return (
    <div className="mx-auto max-w-2xl flex flex-col" style={{ height: 'calc(100dvh - 64px)' }}>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
        <Link
          href="/training"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
        >
          <ArrowLeft className="size-4 text-zinc-600 dark:text-zinc-400" />
        </Link>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-zinc-900 dark:text-white text-sm">Your trainer</p>
          <p className="text-xs text-zinc-400">Private conversation</p>
        </div>
      </div>

      {/* Message list */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-1"
      >
        {/* Load older button */}
        {hasMore && (
          <div className="flex justify-center pb-3">
            <button
              onClick={() => void loadOlder()}
              disabled={loadingMore}
              className="flex items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 px-4 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50 transition-colors"
            >
              {loadingMore
                ? <Loader2 className="size-3 animate-spin" />
                : <ChevronUp className="size-3" />}
              {loadingMore ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}

        {allMessages.length === 0 && (
          <p className="text-center text-sm text-zinc-400 py-8">
            No messages yet — say hi!
          </p>
        )}

        {allMessages.map((msg, idx) => {
          const isMe = msg.senderId === myId
          const time = new Date(msg.createdAt).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit',
          })
          return (
            <div
              key={msg.id}
              // data-msg-id marks unread incoming bubbles for IntersectionObserver
              {...(!isMe && msg.readAt === null ? { 'data-msg-id': msg.id } : {})}
            >
              <div className={cn('flex', isMe ? 'justify-end' : 'justify-start')}>
                <div className={cn(
                  'max-w-[75%] rounded-2xl px-4 py-2.5 text-sm',
                  isMe
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 rounded-br-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white rounded-bl-sm',
                )}>
                  <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>
                  <p className="text-[10px] mt-1 text-zinc-400">{time}</p>
                </div>
              </div>
              {isMe && idx === lastOutgoingIdx && (
                <p className="text-right text-[10px] text-zinc-400 mt-0.5 pr-1">
                  {msg.readAt
                    ? `Seen ${new Date(msg.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
                    : 'Delivered'}
                </p>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleSend() }
            }}
            placeholder="Message your trainer…"
            rows={1}
            className="flex-1 resize-none rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-4 py-3 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 max-h-32 overflow-y-auto"
          />
          <button
            onClick={() => void handleSend()}
            disabled={!input.trim() || sending}
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-30 transition-opacity"
          >
            {sending
              ? <Loader2 className="size-4 animate-spin" />
              : <Send className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  )
}
