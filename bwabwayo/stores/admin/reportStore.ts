import { create } from 'zustand'
import { BASE_URL } from '@/lib/api';

interface ReportStore {
  reports: []
  getReports: () => Promise<void>
  addReportReply: (id: number, reply: string, penalizable: boolean) => Promise<void>
}

export const useReportStore = create<ReportStore>((set) => ({
  reports: [],
  getReports: async () => {
    const requestUrl = `${BASE_URL}/api/support/report`;
    const response = await fetch(requestUrl)
    const data = await response.json()
    set({ reports: data.content })
  },

  addReportReply: async (id: number, reply: string, penalizable: boolean) => {
    const requestUrl = `${BASE_URL}/api/support/report/reply`;
    const response = await fetch(requestUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id, reply, penalizable }),
    })
    
    if (response.ok) {
      // 답변 추가 후 목록 새로고침
      const data = await fetch(`${BASE_URL}/api/support/report`)
      const newData = await data.json()
      set({ reports: newData.content })
    }
  },
}))
