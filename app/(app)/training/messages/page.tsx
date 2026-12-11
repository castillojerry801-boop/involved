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
  const [allLoaded, setAllLoaded]     = useState(false)
  const [myId, setMyId]               = useState<string | null>(null)
  const [input, setInput]             = useState('')
  const [sending, setSending]         = useState(false)
  const [loading, setLoading]         = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [noTrainer, setNoTrainer]     = useState(false)
  const bottomRef                     = useRef<HTMLDivElement>(null)
  const listRef                       = useRef<HTMLDivElement>(null)
  const inputRef                      = useRef<HTMLTextAreaElement>(null)
  const prevScrollHeightRef           = useRef(0)

  // Deduplicated view: older batches prepended, recent batch replaces the tail.
  const allMessages = useMemo(() => {
    const recentIds = new Set(recentMsgs.map(m => m.id))
    return [...olderMsgs.filter(m => !recentIds.has(m.id)), ...recentMsgs]
  }, [olderMsgs, recentMsgs])

  const fetchLatest = useCallback(async () => {
    // Never mark messages as read while the tab is hidden — that would trigger
    // "Seen" without the user actually viewing the conversation.
    if (document.visibilityState === 'hidden') return
    const r = await fetch('/api/training/messages')
    if (r.status === 404) { setNoTrainer(true); setLoading(false); return }
    if (!r.ok) { setLoading(false); return }
    const d = await r.json() as { messages: TrainerMessage[]; myId: string; hasMore: boolean }
    setRecentMsgs(d.messages)
    setHasMore(d.hasMore)
    setMyId(d.myId)
    setLoading(false)
  }, [])

  useEffect(() => {
    void fetchLatest()
    const timer = setInterval(() => void fetchLatest(), 10_000)
    // Fetch immediately when the user returns to the tab so Seen updates promptly.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void fetchLatest()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [fetchLatest])

  // Auto-scroll to bottom when new messages arrive via poll.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [recentMsgs])

  // Restore scroll position after prepending older messages so the viewport
  // stays anchored to the same content, not the new top.
  useLayoutEffect(() => {
    if (prevScrollHeightRef.current > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight - prevScrollHeightRef.current
      prevScrollHeightRef.current = 0
    }
  }, [olderMsgs])

  const loadOlder = async () => {
    const oldest = allMessages[0]
    if (!oldest || loadingMore) return
    setLoadingMore(true)
    prevScrollHeightRef.current = listRef.current?.scrollHeight ?? 0
    const r = await fetch(
      `/api/training/messages?before=${encodeURIComponent(oldest.createdAt)}`,
    )
    if (r.ok) {
      const d = await r.json() as { messages: TrainerMessage[]; myId: string; hasMore: boolean }
      if (d.messages.length > 0) {
        setOlderMsgs(prev => [...d.messages, ...prev])
      } else {
        setAllLoaded(true)
      }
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
    if (r.ok) await fetchLatest()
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
      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {hasMore && !allLoaded && (
          <div className="flex justify-center">
            <button
              onClick={() => void loadOlder()}
              disabled={loadingMore}
              className="flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors disabled:opacity-50"
            >
              {loadingMore
                ? <Loader2 className="size-3 animate-spin" />
                : <ChevronUp className="size-3" />}
              Load older messages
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
            <div key={msg.id}>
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
