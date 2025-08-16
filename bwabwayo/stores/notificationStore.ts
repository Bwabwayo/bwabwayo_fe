import { create } from 'zustand';
import { useAuthStore } from './auth/authStore';
import { registerRefreshCallback, unregisterRefreshCallback } from './auth/authStore';
import { EventSourcePolyfill } from 'event-source-polyfill';

export interface Notification {
    id: number;
    title: string;
    message: string;
    createdAt: string;
    thumbnail: string;
    unreadCount: number;
    receiverId: string;
    productId: number;
    chatroomId: number;
}

interface NotificationResponse {
    totalUnread: number;
    size: number;
    results: Notification[];
}

interface HintData {
    receiverId: string;
    productId: number;
    chatroomId: number;
    message: string;
}

interface NotificationStore {
    notifications: Notification[];
    unreadCount: number;
    isLoading: boolean;
    isPolling: boolean;
    isSSEConnected: boolean;
    useSSE: boolean;
    isNotificationModalOpen: boolean;
    fetchNotifications: () => Promise<void>;
    fetchNotificationCount: () => Promise<void>;
    startPolling: (interval?: number) => void;
    stopPolling: () => void;
    startSSE: () => void;
    stopSSE: () => void;
    toggleNotificationMethod: () => void;
    markAsRead: (id: number) => void;
    markAsReadByChatroomId: (chatroomId: number) => Promise<void>;
    clearAll: () => void;
    setUnreadCount: (count: number) => void;
    setNotificationModalOpen: (isOpen: boolean) => void;
    sendHintNotification: (hintData: HintData) => Promise<void>;
}

export const useNotificationStore = create<NotificationStore>((set, get) => {
    let pollingInterval: NodeJS.Timeout | null = null;
    let currentInterval: number = 1500; // 현재 폴링 간격 저장
    let eventSource: EventSourcePolyfill | null = null;
    
    // 토큰 갱신 성공 시 알림 방식에 따라 재시작 콜백
    const restartNotificationCallback = () => {
        const { isPolling, isSSEConnected, useSSE } = get();
        if (useSSE && isSSEConnected) {
            console.log('🔄 토큰 갱신 성공, SSE 재연결');
            get().startSSE();
        } else if (!useSSE && isPolling) {
            console.log('🔄 토큰 갱신 성공, 알림 폴링 재시작');
            get().startPolling(currentInterval);
        }
    };
    
    return {
        notifications: [],
        unreadCount: 0,
        isLoading: false,
        isPolling: false,
        isSSEConnected: false,
        useSSE: true,
        isNotificationModalOpen: false,
        
        fetchNotifications: async () => {
            try {
                set({ isLoading: true });
                
                // 알림창이 열려있을 때만 전체 알림 목록을 가져옴
                if (get().isNotificationModalOpen) {
                    // authenticatedFetch를 사용하여 토큰 자동 갱신 처리
                    const response = await useAuthStore.getState().authenticatedFetch('https://i13e202.p.ssafy.io/be/api/notifications');
                    
                    if (response.ok) {
                        const data: NotificationResponse = await response.json();
                        // const totalUnread = data.results.reduce((sum, notif) => sum + notif.unreadCount, 0);
                        const totalUnread = data.totalUnread;
                        set({ 
                            notifications: data.results,
                            unreadCount: totalUnread
                        });
                    } else if (response.status === 401) {
                        console.log('❌ 토큰이 만료되어 알림 수신을 중지합니다.');
                        if (get().useSSE) {
                            get().stopSSE();
                        } else {
                            get().stopPolling();
                        }
                    }
                } else {
                    // 알림창이 닫혀있을 때는 카운트만 가져옴
                    await get().fetchNotificationCount();
                }
            } catch (error) {
                console.error('Failed to fetch notifications:', error);
                // 에러 발생 시에도 연결은 계속 유지 (토큰 갱신 후 재시도)
            } finally {
                set({ isLoading: false });
            }
        },
        
        startPolling: (interval: number = 1500) => {
            // SSE가 활성화되어 있으면 폴링을 시작하지 않음
            if (get().useSSE) {
                console.log('⚠️ SSE가 활성화되어 있어 폴링을 시작하지 않습니다.');
                return;
            }
            
            // 기존 폴링 중지
            if (pollingInterval) {
                clearInterval(pollingInterval);
            }
            
            // 현재 간격 저장
            currentInterval = interval;
            
            console.log('🚀 알림 폴링 시작');
            
            // 즉시 한 번 실행
            get().fetchNotifications();
            
            // 주기적으로 실행
            pollingInterval = setInterval(() => {
                get().fetchNotifications();
            }, interval);
            
            set({ isPolling: true });
            
            // 토큰 갱신 콜백 등록 (폴링 시작 시에만)
            registerRefreshCallback(restartNotificationCallback);
        },
        
        stopPolling: () => {
            if (pollingInterval) {
                clearInterval(pollingInterval);
                pollingInterval = null;
            }
            set({ isPolling: false });
            
            // 폴링 중지 시 콜백 제거
            unregisterRefreshCallback(restartNotificationCallback);
        },
        
        startSSE: () => {
            // 폴링이 활성화되어 있으면 SSE를 시작하지 않음
            if (!get().useSSE) {
                console.log('⚠️ 폴링이 활성화되어 있어 SSE를 시작하지 않습니다.');
                return;
            }
            
            // 기존 SSE 연결 종료
            if (eventSource) {
                eventSource.close();
            }
            
            // 기존 폴링 중지
            if (pollingInterval) {
                clearInterval(pollingInterval);
                pollingInterval = null;
            }
            
            const token = useAuthStore.getState().getToken();
            if (!token) {
                console.log('❌ 토큰이 없어 SSE를 시작할 수 없습니다.');
                return;
            }
            
            console.log('🔌 SSE 연결 시작');
            
            try {
                eventSource = new EventSourcePolyfill('https://i13e202.p.ssafy.io/be/api/notifications/stream', {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    }
                });
                
                eventSource.onopen = () => {
                    console.log('✅ SSE 연결 성공');
                    set({ isSSEConnected: true, isPolling: false });
                };
                
                eventSource.onmessage = (event) => {
                    console.log('📨 SSE 메시지 수신:', event);
                    // 일반 메시지 처리
                };
                
                eventSource.addEventListener('notification', (event) => {
                    console.log('🔔 알림 이벤트 수신:', event);
                    // notification 이벤트 수신 시 알림창 상태에 따라 다른 처리
                    if (get().isNotificationModalOpen) {
                        // 알림창이 열려있을 때는 전체 알림 목록 새로고침
                        get().fetchNotifications();
                    } else {
                        // 알림창이 닫혀있을 때는 카운트만 새로고침
                        get().fetchNotificationCount();
                    }
                });

                eventSource.addEventListener('hint', (event: any) => {
                    console.log('💡 힌트 이벤트 수신:', event);
                    try {
                        const hintData = JSON.parse(event.data || '{}');
                        // hint 이벤트 수신 시 POST 요청으로 알림 전송
                        get().sendHintNotification(hintData);
                    } catch (error) {
                        console.error('❌ 힌트 데이터 파싱 오류:', error);
                    }
                });
                
                eventSource.onerror = async (error) => {
                    console.error('❌ SSE 연결 오류:', error);
                    set({ isSSEConnected: false });
                    
                    // 토큰 만료로 인한 401 에러인지 확인
                    try {
                        // 간단한 API 호출로 토큰 상태 확인 (authenticatedFetch가 자동으로 토큰 갱신 처리)
                        const response = await useAuthStore.getState().authenticatedFetch('https://i13e202.p.ssafy.io/be/api/notifications');
                        
                        if (response.ok) {
                            // 토큰이 유효하거나 갱신된 경우 SSE 재연결 시도
                            console.log('🔄 토큰이 유효하거나 갱신되었으므로 SSE 재연결 시도');
                            setTimeout(() => {
                                if (get().useSSE) {
                                    get().startSSE();
                                }
                            }, 1000); // 1초 후 재연결
                            return;
                        }
                    } catch (tokenCheckError) {
                        console.log('🔍 토큰 상태 확인 실패, 폴링으로 전환');
                    }
                    
                    // 토큰 갱신이 실패했거나 다른 오류인 경우 폴링으로 폴백
                    console.log('🔄 SSE 오류로 폴링으로 전환');
                    get().startPolling(3000); // 3초 간격으로 폴링
                };
                
                // 토큰 갱신 콜백 등록
                registerRefreshCallback(restartNotificationCallback);
                
            } catch (error) {
                console.error('❌ SSE 연결 실패:', error);
                set({ isSSEConnected: false });
                
                // SSE 실패 시 폴링으로 폴백
                console.log('🔄 SSE 실패로 폴링으로 전환');
                get().startPolling(3000);
            }
        },
        
        stopSSE: () => {
            if (eventSource) {
                eventSource.close();
                eventSource = null;
            }
            set({ isSSEConnected: false });
            
            // SSE 중지 시 콜백 제거
            unregisterRefreshCallback(restartNotificationCallback);
        },
        
        toggleNotificationMethod: () => {
            const currentUseSSE = get().useSSE;
            const newUseSSE = !currentUseSSE;
            
            set({ useSSE: newUseSSE });
            
            if (newUseSSE) {
                // SSE로 전환
                get().stopPolling();
                get().startSSE();
            } else {
                // 폴링으로 전환
                get().stopSSE();
                get().startPolling(currentInterval);
            }
        },
        
        markAsRead: (id) => set((state) => {
            const notification = state.notifications.find(notif => notif.id === id);
            // const unreadCountToSubtract = notification ? notification.unreadCount : 0;
            
            return {
                notifications: state.notifications.map(notif => 
                    notif.id === id ? { ...notif, unreadCount: 0 } : notif
                ),
                // unreadCount: Math.max(0, state.unreadCount - unreadCountToSubtract)
                unreadCount: Math.max(0, state.unreadCount - 1)
            };
        }),
        
        markAsReadByChatroomId: async (chatroomId: number) => {
            try {
                console.log(`📤 채팅방 ID ${chatroomId} 관련 알림 읽음 처리`);
                
                const response = await useAuthStore.getState().authenticatedFetch(`https://i13e202.p.ssafy.io/be/api/notifications/mark/chat/${chatroomId}`, {
                    method: 'POST',
                });

                if (response.ok) {
                    console.log('✅ 채팅방 ID 관련 알림 읽음 처리 성공');
                    // 알림 읽음 처리 후 알림창 상태에 따라 다른 처리
                    if (get().isNotificationModalOpen) {
                        // 알림창이 열려있을 때는 전체 알림 목록 새로고침
                        get().fetchNotifications();
                    } else {
                        // 알림창이 닫혀있을 때는 카운트만 새로고침
                        get().fetchNotificationCount();
                    }
                } else {
                    console.error('❌ 채팅방 ID 관련 알림 읽음 처리 실패:', response.status);
                }
            } catch (error) {
                console.error('❌ 채팅방 ID 관련 알림 읽음 처리 중 오류:', error);
            }
        },
        
        clearAll: () => set({
            notifications: [],
            unreadCount: 0
        }),
        
        setUnreadCount: (count) => set({ unreadCount: count }),

        sendHintNotification: async (hintData: HintData) => {
            try {
                console.log('📤 힌트 알림 전송:', hintData);
                
                const response = await useAuthStore.getState().authenticatedFetch('https://i13e202.p.ssafy.io/be/api/notifications/send', {
                    method: 'POST',
                    body: JSON.stringify(hintData),
                });

                if (response.ok) {
                    console.log('✅ 힌트 알림 전송 성공');
                    // 알림 전송 성공 후 알림창 상태에 따라 다른 처리
                    if (get().isNotificationModalOpen) {
                        // 알림창이 열려있을 때는 전체 알림 목록 새로고침
                        get().fetchNotifications();
                    } else {
                        // 알림창이 닫혀있을 때는 카운트만 새로고침
                        get().fetchNotificationCount();
                    }
                } else {
                    console.error('❌ 힌트 알림 전송 실패:', response.status);
                }
            } catch (error) {
                console.error('❌ 힌트 알림 전송 중 오류:', error);
            }
        },

        fetchNotificationCount: async () => {
            try {
                const response = await useAuthStore.getState().authenticatedFetch('https://i13e202.p.ssafy.io/be/api/notifications/count');
                if (response.ok) {
                    const data = await response.json();
                    set({ unreadCount: data.totalUnread });
                } else {
                    console.error('❌ 알림 카운트 조회 실패:', response.status);
                }
            } catch (error) {
                console.error('❌ 알림 카운트 조회 중 오류:', error);
            }
        },

        setNotificationModalOpen: (isOpen) => set({ isNotificationModalOpen: isOpen })
    };
});
