'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

export default function TestPage() {
  const [msg, setMsg] = useState('Loading...')

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('ping')
      .select('id,msg,created_at')
      .limit(1)
      .then(({ data, error }) => {
        if (error) setMsg('Error: ' + error.message)
        else if (data && data.length) setMsg('OK: ' + data[0].msg)
        else setMsg('OK: pingは空っぽやけど接続できてるで')
      })
  }, [])

  return <div className="p-6 text-xl">{msg}</div>
}
