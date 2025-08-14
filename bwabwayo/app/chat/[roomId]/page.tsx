'use client'

import ChatModal from '@/components/chat/ChatModal'
import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useChatRoomStore } from '@/stores/chatting/chatRoomStore'
import { useModalStore } from '@/stores/modalStore'
import AllModals from '@/components/chat/modals/AllModals'
import VideoPortal from '@/components/openvidu/VideoPortal'
import ReservationModal from '@/components/chat/ReservationModal'
import { ReportModal } from '@/components/chat/modals/ReportModal'
import Link from 'next/link'

// normalizeDate를 페이지에도 복사 (혹은 별도 유틸로 분리)
const normalizeDate = (value: any): Date => {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  let s = String(value);
  s = s.replace(/(\.\d{3})\d+/, '$1');
  if (!/[zZ]|[+\-]\d{2}:\d{2}$/.test(s)) s += 'Z';
  const d = new Date(s);
  return isNaN(d.getTime()) ? new Date() : d;
};

// 전역에서 사용할 채팅방 정보 가져오는 함수
const useChatRoomInfo = () => {
  const { currentSelectedRoom } = useChatRoomStore();

  if (!currentSelectedRoom) return null;

  const { product, seller, buyer, userId } = currentSelectedRoom;
  const isCurrentUserBuyer = userId === buyer.id;
  const partner = isCurrentUserBuyer ? seller : buyer;

  return {
    product: {
      ...product,
      formattedPrice: product.price?.toLocaleString() + '원',
      formattedShippingFee: product.shippingFee?.toLocaleString() + '원',
      deliveryMethods: [
        product.canDirect && '직거래',
        product.canDelivery && '일반택배'
      ].filter(Boolean).join('/')
    },
    partner,
    currentUser: isCurrentUserBuyer ? buyer : seller,
    isCurrentUserBuyer,
    isCurrentUserSeller: userId === seller.id,
    roomId: currentSelectedRoom.roomId,
    userId: currentSelectedRoom.userId,
    unreadCount: currentSelectedRoom.unreadCount,
    lastMessage: currentSelectedRoom.lastMessage
  };
};

export default function ChatRoomPage() {
  const params = useParams()
  const router = useRouter()
  const roomId = Number(params.roomId)

  const {
    messages,
    getMessageHistory,
    connectStomp,
    currentSelectedRoom,
    sendMessage,
    getRoomList,
    setCurrentSelectedRoom,
    isConnected,
    stompClient,
    isConnecting,
    disconnectStomp,
  } = useChatRoomStore()

  const { closePaymentModal } = useModalStore()
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const chatContainerRef = useRef<HTMLDivElement>(null)

  const chatInfo = useChatRoomInfo();

  const [isReservationModalOpen, setIsReservationModalOpen] = useState(false);
  const [isHeaderModalOpen, setIsHeaderModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);

  const {
    videoRoomId,
    openVideoChat,
    closeVideoChat,
    isVideoChatOpen,
  } = useChatRoomStore();

  const handleVideoButtonClick = () => {
    const id = videoRoomId || roomId;
    openVideoChat(id);
  };

  // 채팅방 목록 로드
  useEffect(() => {
    (async () => {
      try {
        await getRoomList();
      } catch (e) {
        console.error(e);
      }
    })();
  }, [getRoomList]);

  // 방 바뀔 때 메시지 초기화
  useEffect(() => {
    // 방 바뀌면 메시지 초기화
    useChatRoomStore.getState().clearMessages();

    (async () => {
      await getMessageHistory(roomId);
      // 연결 상태와 무관하게 '구독' 호출 (connectStomp가 내부에서 처리)
      connectStomp(roomId);
      setIsInitialized(true);
    })();

    // 방 바뀌거나 떠날 때 구독 해제
    return () => useChatRoomStore.getState().unsubscribeRoom();
  }, [roomId]);

  // 초기화 (히스토리 로드 + 구독 연결)
  useEffect(() => {
    if (currentSelectedRoom && currentSelectedRoom.roomId === roomId && !isInitialized) {
      (async () => {
        try {
          await getMessageHistory(roomId);
          connectStomp(roomId);
          setIsInitialized(true);
        } catch (e) {
          console.error('초기화 실패:', e);
        }
      })();
    }
  }, [currentSelectedRoom, roomId, getMessageHistory, connectStomp, isInitialized]);

  // STOMP 상태 모니터링: 부드럽게 재시도(자동 재연결과 충돌하지 않게)
  useEffect(() => {
    if (!isConnected && !isConnecting && roomId) {
      const t = setTimeout(() => connectStomp(roomId), 1500);
      return () => clearTimeout(t);
    }
  }, [isConnected, isConnecting, roomId, connectStomp]);

  // 메시지 추가 시 스크롤
  useEffect(() => {
    if (messages && messages.length > 0 && chatContainerRef.current) {
      const c = chatContainerRef.current;
      const nearBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 100;
      if (nearBottom) {
        setTimeout(() => {
          if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
          }
        }, 10);
      }
    }
  }, [messages]);

  // 진입 시 맨 아래로
  useEffect(() => {
    if (isInitialized && chatContainerRef.current) {
      setTimeout(() => {
        if (chatContainerRef.current) {
          chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [isInitialized]);

  // 언마운트 시 정리
  useEffect(() => {
    return () => {
      disconnectStomp();
    }
  }, [disconnectStomp]);

  const getMyUserId = () => currentSelectedRoom?.userId.toString() || null;
  const myUserId = getMyUserId();

  const getPartnerInfo = () => {
    if (!chatInfo) return null;
    const partner = chatInfo.partner;
    const isPartnerSeller = 'avgRating' in partner;
    return {
      nickname: partner.nickname,
      profileImageUrl: partner.profileImageUrl,
      avgRating: isPartnerSeller ? (partner as any).avgRating : null,
      reviewCount: isPartnerSeller ? (partner as any).reviewCount : 0,
      dealCount: isPartnerSeller ? (partner as any).dealCount : 0,
      isPartnerSeller
    };
  };

  const partnerInfo = getPartnerInfo();

  if (!chatInfo || !partnerInfo) {
    return (
      <div className="h-full flex items-center justify-center">
        <p className="text-gray-500">채팅방 정보를 불러오는 중...</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col justify-between relative overflow-hidden">
      {/* 헤더 */}
      <div className="absolute top-0 left-0 right-0 bg-white border-b border-gray-200 z-2 flex flex-col px-5 py-4 gap-2">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl mb-1 font-semibold text-black">{partnerInfo.nickname}</h1>
          <ul className="flex items-center h-5 gap-1 cursor-pointer" onClick={() => setIsHeaderModalOpen(true)}>
            <li className="w-1 h-1 bg-gray-400 rounded-full"></li>
            <li className="w-1 h-1 bg-gray-400 rounded-full"></li>
            <li className="w-1 h-1 bg-gray-400 rounded-full"></li>
          </ul>
        </div>

        <div className="flex gap-2">
          <div className="w-15 h-15 bg-gray-200 flex items-center justify-center overflow-hidden rounded border border-[#eee]">
            <img
              src={chatInfo.product.imageUrl || `${process.env.NEXT_PUBLIC_PUBLIC_URL}/image/no-image.jpg`}
              alt="상품 이미지"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Link className="text-md text-gray-500" href={`/product/${chatInfo.product.id}`}>{chatInfo.product.title}</Link>
            <span className="text-md font-semibold text-black">{chatInfo.product.formattedPrice}</span>
          </div>
        </div>
      </div>

      {/* 헤더 모달 */}
      {isHeaderModalOpen && (
        <div className="absolute inset-0 z-20">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsHeaderModalOpen(false)} />
          <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-lg">
            <div
              className="h-[70px] flex items-center justify-center cursor-pointer hover:bg-gray-50"
              onClick={() => { setIsHeaderModalOpen(false); setIsReportModalOpen(true); }}
            >
              <span className="text-black font-medium">신고하기</span>
            </div>
          </div>
        </div>
      )}

      {/* 본문 */}
      <div ref={chatContainerRef} className="chat-container overflow-y-auto p-4 pt-[160px] flex-1">
        <div className="mb-10 flex flex-col gap-2 items-center">
          <div className="w-[100px] h-[100px] bg-gray-200 rounded-full flex items-center justify-center overflow-hidden">
            <img
              src={partnerInfo.profileImageUrl || `${process.env.NEXT_PUBLIC_PUBLIC_URL}/image/no-image.jpg`}
              alt="파트너 프로필"
              className="w-full h-full object-cover"
            />
          </div>
          <h1 className="text-[18px] font-bold text-black">{partnerInfo.nickname}</h1>

          {partnerInfo.isPartnerSeller ? (
            <>
              <div className="flex items-center gap-1 mb-2">
                <p className="text-sm text-gray-500">
                  {partnerInfo.avgRating ? Number(partnerInfo.avgRating).toFixed(1) : '신규'}
                </p>
                <img src={`${process.env.NEXT_PUBLIC_PUBLIC_URL}/icon/star-on.svg`} className="pb-1" alt="별점" />
                <p className="text-sm text-gray-500">({partnerInfo.reviewCount || 0})</p>
              </div>
              <p className="text-sm text-gray-500">
                지금까지 {partnerInfo.dealCount || 0}개의 상품을 판매했어요
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-500">함께 안전한 거래를 진행해요!</p>
          )}
        </div>

        {!messages || messages.length === 0 || !messages.every(msg => msg && typeof msg === 'object') ? (
          <div className="text-center text-gray-500 py-8">
            <p>아직 메시지가 없습니다.</p>
            <p className="text-md mt-10">첫 번째 메시지를 보내보세요!</p>
          </div>
        ) : (
          <>
            {messages
              .filter(m => m && typeof m === 'object')
              .sort((a, b) => normalizeDate(a.createdAt).getTime() - normalizeDate(b.createdAt).getTime())
              .map((message, index) => {
                const d = normalizeDate(message.createdAt);
                const timeText = isNaN(d.getTime())
                  ? ''
                  : d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', hour12: true });

                if (message.type === 'IMAGE') {
                  const isMine = String(message.senderId) === String(myUserId);
                  return (
                    <div key={`${message.type}-${index}-${message.createdAt}`} className={`mb-4 flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-xs lg:max-w-md ${isMine ? 'order-2' : 'order-1'}`}>
                        <AllModals message={message} type={message.type} />
                      </div>
                      <div className={`text-sm text-[#666666] ${isMine ? 'order-1' : 'order-2'}`}>{timeText}</div>
                    </div>
                  )
                }

                if (message.type !== 'TEXT') {
                  return (
                    <div key={`${message.type}-${index}-${message.createdAt}`} className="w-full flex justify-center my-6">
                      <AllModals message={message} type={message.type} />
                    </div>
                  )
                }

                if (!myUserId) {
                  return (
                    <div key={`loading-${index}`} className="mb-4 flex items-end gap-2 justify-start">
                      <div className="max-w-xs lg:max-w-md px-4 py-2 rounded-full bg-gray-200 animate-pulse">
                        <div className="text-md text-transparent">메시지를 불러오는 중...</div>
                      </div>
                    </div>
                  )
                }

                const isMine = String(message.senderId) === String(myUserId)
                return (
                  <div key={`${message.senderId}-${index}-${message.createdAt}`} className={`mb-4 flex items-end gap-2 justify-start ${isMine ? 'flex-row-reverse' : ''}`}>
                    <div className={`max-w-xs lg:max-w-md px-4 py-2 rounded-full ${isMine ? 'bg-[#FFAE00] text-white py-4 px-5' : 'bg-[#979CA4] text-white py-4 px-5'}`}>
                      <div className="text-md">{message.content}</div>
                    </div>
                    <div className="text-sm text-[#666666]">{timeText}</div>
                  </div>
                )
              })}
          </>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* 예약 모달 */}
      {isReservationModalOpen && <ReservationModal onClose={() => setIsReservationModalOpen(false)} chatRoomId={roomId} />}

      {/* 신고 모달 */}
      {isReportModalOpen && (
        <ReportModal
          isOpen={isReportModalOpen}
          onClose={() => setIsReportModalOpen(false)}
          sellerNickname={partnerInfo.nickname}
          sellerId={(chatInfo.partner as any).id?.toString?.() ?? ''}
        />
      )}

      <ChatModal onOpenReservationModal={() => setIsReservationModalOpen(true)} myUserId={myUserId} />

      {/* 화상 채팅 */}
      {isVideoChatOpen && (
        <VideoPortal
          videoRoomId={videoRoomId || roomId}
          onClose={closeVideoChat}
        />
      )}
    </div>
  )
}
