'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export default function AdminPage() {
  const router = useRouter()

  useEffect(() => {
    // 페이지 로드 시 inquiries로 리다이렉트
    router.push('/admin/inquiries')
  }, [router])

  return (
    <div className="flex items-center justify-center h-64">
      <div className="text-lg text-gray-500">리다이렉트 중...</div>
    </div>
  )
}