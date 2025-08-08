'use client';

import { OpenVidu, Publisher } from 'openvidu-browser';
import axios from 'axios';
import React, { useEffect, useRef, useState } from 'react';
import './UserVideo.css';
import UserVideoComponent from './UserVideoComponent';
import { useChatRoomStore } from '@/stores/chatting/chatRoomStore';

interface VideoConferenceState {
  mySessionId: string;
  myUserName: string;
  session: any;
  mainStreamManager: any;
  publisher: any;
  subscribers: any[];
  currentVideoDevice?: any;
  token?: string;
}

export default function VideoConference({
  videoRoomId,
  onClose,
}: {
  videoRoomId: number;
  onClose?: () => void;
}) {
  const currentSelectedRoom = useChatRoomStore((s) => s.currentSelectedRoom);
  const closeVideoChat = useChatRoomStore((s) => s.closeVideoChat);
  const videoSessionId = useChatRoomStore((s) => s.videoSessionId); // 저장된 세션ID
  const isVideoChatOpen = useChatRoomStore((s) => s.isVideoChatOpen); // 🔹 재조인 트리거

  const getCurrentUserInfo = () => {
    if (!currentSelectedRoom) return null;
    const { userId, userNickname } = currentSelectedRoom;
    return {
      userId: String(userId),
      nickname: userNickname || `User_${userId}`,
    };
  };
  const userInfo = getCurrentUserInfo();

  const [state, setState] = useState<VideoConferenceState>({
    mySessionId: (videoSessionId || String(videoRoomId) || '').toString(),
    myUserName: userInfo?.nickname || 'Participant' + Math.floor(Math.random() * 100),
    session: undefined,
    mainStreamManager: undefined,
    publisher: undefined,
    subscribers: [],
  });

  /** OpenVidu 인스턴스는 한 번 생성해서 계속 재사용 */
  const OVRef = useRef<OpenVidu | null>(null);

  /** 중복 조인 방지용 */
  const isJoiningRef = useRef(false);

  /** StrictMode 이중 마운트 가드 */
  const didMountRef = useRef(false);

  /** 언마운트/조인 취소 플래그 */
  const abortRef = useRef(false);

  useEffect(() => {
    if (didMountRef.current) return; // StrictMode 두 번째 마운트 무시
    didMountRef.current = true;

    joinSession();

    const handleBeforeUnload = () => {
      leaveSession({ fromUnmount: true });
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      abortRef.current = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // 개발 중 HMR로 자주 언마운트 → 재조인 대비 세션만 정리
      leaveSession({ fromUnmount: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 🔹 HMR/StrictMode 등으로 세션이 끊긴 뒤에도 자동 재조인
  useEffect(() => {
    if (!isVideoChatOpen) return;
    if (!state.session && !isJoiningRef.current) {
      console.log('[VC] rejoin trigger (open & no session)', { videoSessionId });
      abortRef.current = false; // 중요: 이전 언마운트에서 true였을 수 있으니 초기화
      joinSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVideoChatOpen, videoSessionId]);

  const handleMainVideoStream = (stream: any) => {
    if (state.mainStreamManager !== stream) {
      setState((prev) => ({ ...prev, mainStreamManager: stream }));
    }
  };

  const deleteSubscriber = (streamManager: any) => {
    const subscribers = [...state.subscribers];
    const index = subscribers.indexOf(streamManager, 0);
    if (index > -1) {
      subscribers.splice(index, 1);
      setState((prev) => ({ ...prev, subscribers }));
    }
  };

  const joinSession = async () => {
    if (isJoiningRef.current) return;  // 이미 조인 중이면 무시
    if (state.session) return;         // 이미 세션 있으면 무시

    isJoiningRef.current = true;
    abortRef.current = false;

    try {
      // 1) OV 인스턴스 1회 생성
      if (!OVRef.current) {
        OVRef.current = new OpenVidu();
        console.log('[VC] OV init. platform:', (OVRef.current as any).platform?.description);
        // @ts-ignore
        console.log('[VC] openvidu-browser version:', OpenVidu.version || 'unknown');
      }

      // 2) 세션 초기화
      const ov = OVRef.current;
      const session = ov.initSession();
      console.log('[VC] A. session init', state.mySessionId, state.myUserName);

      setState((prev) => ({ ...prev, session }));

      // 3) 이벤트 등록
      session.on('streamCreated', (event: any) => {
        const subscriber = session.subscribe(event.stream, undefined);
        setState((prev) => ({
          ...prev,
          subscribers: [...prev.subscribers, subscriber],
        }));
      });

      session.on('streamDestroyed', (event: any) => {
        deleteSubscriber(event.stream.streamManager);
      });

      session.on('exception', (exception: any) => {
        console.warn('[VC] exception', exception);
      });

      session.on('sessionDisconnected', (e: any) => {
        console.warn('[VC] sessionDisconnected:', e?.reason);
      });

      // 4) 토큰 받아서 연결 (이미 있는 세션ID를 우선 사용)
      const token = await getToken();
      if (abortRef.current) return;

      await session.connect(token, { clientData: state.myUserName });
      console.log('[VC] B. connected', session.sessionId);

      // 5) 퍼블리셔 생성
      if (!OVRef.current) {
        console.warn('[VC] OV disposed before publisher init. Abort.');
        return;
      }

      const publisher: Publisher = await OVRef.current.initPublisherAsync(undefined, {
        audioSource: undefined,
        videoSource: undefined,
        publishAudio: true,
        publishVideo: true,
        resolution: '640x480',
        frameRate: 30,
        insertMode: 'APPEND',
        mirror: false,
      });
      console.log('[VC] C. publisher created', publisher.stream?.streamId);

      if (abortRef.current) {
        try {
          publisher?.stream?.dispose?.();
        } catch {}
        return;
      }

      await session.publish(publisher);
      console.log('[VC] D. published', session.sessionId);

      // 6) 현재 비디오 디바이스 세팅
      const devices = await OVRef.current.getDevices();
      const videoDevices = devices.filter((d: any) => d.kind === 'videoinput');
      const currentVideoDeviceId = publisher
        .stream
        .getMediaStream()
        .getVideoTracks()[0]
        .getSettings().deviceId;
      const currentVideoDevice = videoDevices.find((d: any) => d.deviceId === currentVideoDeviceId);

      setState((prev) => ({
        ...prev,
        currentVideoDevice,
        mainStreamManager: publisher,
        publisher,
      }));
    } catch (error: any) {
      console.log('[VC] connect error:', error?.code, error?.message || error);
    } finally {
      isJoiningRef.current = false;
    }
  };

  /**
   * 세션 정리
   * - fromUnmount: true면 UI/스토어는 건드리지 않고, 세션만 정리
   * - fromUnmount: false(기본)면 사용자 의도(나가기 버튼)로 보고 UI 닫기
   */
  const leaveSession = ({ fromUnmount = false }: { fromUnmount?: boolean } = {}) => {
    const mySession = state.session;
    try {
      if (mySession) mySession.disconnect();
    } catch (e) {
      console.warn('[VC] leaveSession disconnect error:', e);
    }

    // 세션 레퍼런스만 정리 (OVRef는 null로 만들지 않음: 재조인 대비)
    setState({
      mySessionId: (videoSessionId || String(videoRoomId) || '').toString(),
      myUserName: userInfo?.nickname || 'Participant' + Math.floor(Math.random() * 100),
      session: undefined,
      subscribers: [],
      mainStreamManager: undefined,
      publisher: undefined,
    });

    if (!fromUnmount) {
      closeVideoChat();
      onClose?.();
    }
  };

  const switchCamera = async () => {
    try {
      if (!OVRef.current || !state.session || !state.mainStreamManager) return;

      const devices = await OVRef.current.getDevices();
      const videoDevices = devices.filter((d: any) => d.kind === 'videoinput');

      if (videoDevices && videoDevices.length > 1) {
        const newVideoDevice = videoDevices.filter(
          (d: any) => d.deviceId !== state.currentVideoDevice?.deviceId
        );

        if (newVideoDevice.length > 0) {
          const newPublisher = OVRef.current.initPublisher(undefined, {
            videoSource: newVideoDevice[0].deviceId,
            publishAudio: true,
            publishVideo: true,
            mirror: true,
          });

          await state.session.unpublish(state.mainStreamManager);
          await state.session.publish(newPublisher);

          setState((prev) => ({
            ...prev,
            currentVideoDevice: newVideoDevice[0],
            mainStreamManager: newPublisher,
            publisher: newPublisher,
          }));
        }
      }
    } catch (e) {
      console.error('[VC] switchCamera error', e);
    }
  };

  const mySessionId = state.mySessionId;

  return (
    <div className="w-full h-full bg-white flex flex-col">
      {state.session !== undefined ? (
        <div className="flex flex-col h-full">
          {/* 헤더 */}
          <div className="bg-gray-800 text-white px-6 py-4 flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <h1 className="text-xl font-semibold">화상 채팅</h1>
              <span className="text-sm text-gray-300">
                {currentSelectedRoom?.product?.title || `세션: ${mySessionId}`}
              </span>
            </div>
            <div className="flex items-center space-x-3">
              <button
                className="px-4 py-2 bg.green-600 text-white rounded-md hover:bg-green-700 transition-colors text-sm"
                onClick={switchCamera}
              >
                카메라 전환
              </button>
              <button
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors text-sm"
                onClick={() => leaveSession({ fromUnmount: false })}
              >
                나가기
              </button>
            </div>
          </div>

          {/* 비디오 컨테이너 */}
          <div className="flex-1 flex p-4 bg-gray-900">
            {/* 메인 비디오 */}
            {state.mainStreamManager !== undefined ? (
              <div className="flex-1 mr-2">
                <div className="bg-gray-800 rounded-lg overflow-hidden h-full">
                  <UserVideoComponent streamManager={state.mainStreamManager} />
                </div>
              </div>
            ) : null}

            {/* 서브 비디오들 */}
            <div className="w-1/3 space-y-2">
              {state.publisher !== undefined && (
                <div
                  className="bg-gray-800 rounded-lg overflow-hidden cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => handleMainVideoStream(state.publisher)}
                >
                  <UserVideoComponent streamManager={state.publisher} />
                </div>
              )}
              {state.subscribers.map((sub: any) => (
                <div
                  key={sub.id}
                  className="bg-gray-800 rounded-lg overflow-hidden cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => handleMainVideoStream(sub)}
                >
                  <UserVideoComponent streamManager={sub} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-center h-full bg-gray-900 text-white">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-4"></div>
            <p>화상채팅을 시작하는 중...</p>
          </div>
        </div>
      )}
    </div>
  );

  /** ----------------------------
   * 토큰 발급 로직 (서버 연동)
   * --------------------------- */
  async function getToken() {
    // 이미 저장된 세션ID가 있으면 새 세션 생성하지 않고 곧바로 사용
    const sessionId = videoSessionId || state.mySessionId;
    if (!sessionId) {
      // 정말로 세션ID가 없다면 그때만 생성 시도
      const created = await createSession();
      return await createToken(created);
    }
    return await createToken(sessionId);
  }

  async function createSession() {
    const response = await axios.post(
      'https://i13e202.p.ssafy.io/be/api/sessions',
      { videoRoomId },
      { headers: { 'Content-Type': 'application/json' } }
    );
    console.log('[VC] 세션발급 성공:', response.data);
    return response.data as string; // sessionId
  }

  async function createToken(sessionId: string) {
    const response = await axios.post(
      `https://i13e202.p.ssafy.io/be/api/sessions/${sessionId}/token`,
      {},
      { headers: { 'Content-Type': 'application/json' } }
    );
    console.log('[VC] 토큰발급 성공:', response.data);
    return response.data as string; // token
  }
}
