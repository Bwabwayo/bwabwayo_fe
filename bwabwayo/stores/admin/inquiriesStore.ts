import { create } from 'zustand'
import { BASE_URL } from '@/lib/api';

interface InquiriesStore {
    inquiries: any[]
    getInquiries: () => void
    addInquiryReply: (inquiryId: number, reply: string) => void
}

export const useInquiriesStore = create<InquiriesStore>((set, get) => ({
    inquiries: [],
    getInquiries: async () => {
        const requestUrl = `${BASE_URL}/api/support/inquery`;
        const res = await fetch(requestUrl, {
            method: 'GET',
        })
        const data = await res.json()
        console.log(data.content)
        set({ inquiries: data.content })
    },

    addInquiryReply: async (inquiryId: number, reply: string) => {
        try {
            const requestUrl = `${BASE_URL}/api/support/inquery/reply`;
            const res = await fetch(requestUrl, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ id: inquiryId, reply: reply }),
            })
            console.log('Reply added:', res)
            
            // 답변 추가 후 목록 다시 불러오기
            get().getInquiries()
        } catch (error) {
            console.error('Error adding reply:', error)
        }
    },
}))

