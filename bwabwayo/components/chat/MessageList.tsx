'use client'

import { memo, useEffect, useRef } from 'react'
import AllModals from './modals/AllModals'

interface ChatMessage {
  roomId: number
  senderId: string
  receiverId: string
  content: string
  type: string
  createdAt: string
  isRead: boolean
}

interface MessageListProps {
  messages: ChatMessage[]
  myUserId: string | null
  isInitialized: boolean
}

const MessageList = memo(({ messages, myUserId, isInitialized }: MessageListProps) => {
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // 메시지가 추가될 때마다 스크롤을 맨 아래로 이동
  useEffect(() => {
    if (messages && messages.length > 0 && messagesEndRef.current) {
      const container = messagesEndRef.current.parentElement
      if (container) {
        const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100
        
        if (isNearBottom) {
          setTimeout(() => {
            if (container) {
              container.scrollTop = container.scrollHeight
            }
          }, 10)
        }
      }
    }
  }, [messages])

  // 채팅방 진입 시 즉시 맨 아래로 스크롤
  useEffect(() => {
    if (isInitialized && messagesEndRef.current) {
      const container = messagesEndRef.current.parentElement
      if (container) {
        setTimeout(() => {
          if (container) {
            container.scrollTop = container.scrollHeight
          }
        }, 100)
      }
    }
  }, [isInitialized])

  if (!messages || messages.length === 0 || !messages.every(msg => msg && typeof msg === 'object')) {
    return (
      <div className="text-center text-gray-500 py-8">
        <p>아직 메시지가 없습니다.</p>
        <p className="text-md mt-10">첫 번째 메시지를 보내보세요!</p>
      </div>
    )
  }

  return (
    <>
      {messages
        .filter(message => message && typeof message === 'object')
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) // 시간순 정렬
        .map((message, index) => {
          // IMAGE 타입 메시지 처리
          if (message.type === "IMAGE") {
            // 내가 보낸 메시지인지 판단 (senderId와 내 사용자 ID 비교)
            const isMine = String(message.senderId) === String(myUserId)
            
            return (
              <div
                key={`${message.type}-${index}-${message.createdAt}`}
                className={`mb-4 flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`max-w-xs lg:max-w-md ${isMine ? 'order-2' : 'order-1'}`}>
                  <AllModals message={message} type={message.type} />
                </div>
                <div className={`text-sm text-[#666666] ${isMine ? 'order-1' : 'order-2'}`}>
                  {new Date(message.createdAt).toLocaleTimeString('ko-KR', {
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true
                  })}
                </div>
              </div>
            )
          }

          // 기타 공지글인 경우 즉시 표시 (myUserId 확인 불필요)
          if (message.type != "TEXT") {
            return (
              <div
                key={`${message.type}-${index}-${message.createdAt}`}
                className="w-full flex justify-center my-6"  // ← 가운데 정렬, 위아래 마진
              >
                <AllModals message={message} type={message.type} />
              </div>
            )
          }

          // 일반 텍스트 메시지인 경우 myUserId 확인 후 표시
          if (!myUserId) {
            return (
              <div
                key={`loading-${index}`}
                className="mb-4 flex items-end gap-2 justify-start"
              >
                <div className="max-w-xs lg:max-w-md px-4 py-2 rounded-full bg-gray-200 animate-pulse">
                  <div className="text-md text-transparent">메시지를 불러오는 중...</div>
                </div>
              </div>
            )
          }

          // 내가 보낸 메시지인지 판단 (senderId와 내 사용자 ID 비교)
          const isMine = String(message.senderId) === String(myUserId)

          // 일반 메시지
          return (
            <div
              key={`${message.senderId}-${index}-${message.createdAt}`}
              className={`mb-4 flex items-end gap-2 justify-start ${isMine ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`max-w-xs lg:max-w-md px-4 py-2 rounded-full ${isMine
                    ? 'bg-[#FFAE00] text-white py-4 px-5'
                    : 'bg-[#979CA4] text-white py-4 px-5'
                  }`}
              >
                <div className="text-md">{message.content}</div>
              </div>
              <div className={`text-sm text-[#666666]`}>
                {new Date(message.createdAt).toLocaleTimeString('ko-KR', {
                  hour: 'numeric',
                  minute: '2-digit',
                  hour12: true
                })}
              </div>
            </div>
          )
        })}

      {/* 스크롤을 위한 빈 div */}
      <div ref={messagesEndRef} />
    </>
  )
})

MessageList.displayName = 'MessageList'

export default MessageList
