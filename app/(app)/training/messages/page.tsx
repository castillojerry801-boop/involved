'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { ArrowLeft, Send, Loader2, MessageCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TrainerMessage {
  id: string
  senderId: string
  body: string
  readAt: string | null
  createdAt: string
}

export default function TrainerMessagesPage() {
  const [messages, setMessages]   = useState<TrainerMessage[]>([])
  const [myId, setMyId]           = useState<string | null>(null)
  const [input, setInput]         = useState('')
  const [sending, setSending]     = useState(false)
  const [loading, setLoading]     = useState(true)
  const [noTrainer, setNoTrainer] = useState(false)
  const bottomRef                 = useRef<HTMLDivElement>(null)
  const inputRef                  = useRef<HTMLTextAreaElement>(null)

  const fetchMessages = useCallback(async () => {
    const r = await fetch('/api/training/messages')
    if (r.status === 404) { setNoTrainer(true); setLoading(false); return }
    if (!r.ok) { setLoading(false); return }
    const d = await r.json() as { messages: TrainerMessage[]; myId: string }
    setMessages(d.messages)
    setMyId(d.myId)
    setLoading(false)
  }, [])

  useEffect(() => {
    void fetchMessages()
    // Poll every 10 s to show new replies without page refresh
    const timer = setInterval(() => void fetchMessages(), 10_000)
    return () => clearInterval(timer)
  }, [fetchMessages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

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
    if (r.ok) await fetchMessages()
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
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <p className="text-center text-sm text-zinc-400 py-8">
            No messages yet — say hi!
          </p>
        )}
        {messages.map(msg => {
          const isMe = msg.senderId === myId
          const time = new Date(msg.createdAt).toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit',
          })
          return (
            <div key={msg.id} className={cn('flex', isMe ? 'justify-end' : 'justify-start')}>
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
