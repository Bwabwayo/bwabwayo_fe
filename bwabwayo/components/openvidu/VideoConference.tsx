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

  const getCurrentUserInfo = () => {
    if (!currentSelectedRoom) return null;
    const { userId, userNickname } = currentSelectedRoom;
    return {
      userId: userId.toString(),
      nickname: userNickname || `User_${userId}`,
    };
  };
  const userInfo = getCurrentUserInfo();

  const [state, setState] = useState<VideoConferenceState>({
    mySessionId: (videoSessionId || videoRoomId?.toString() || '').toString(),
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
    console.log('OpenVidu initialized');
    if (didMountRef.current) {
      // StrictMode 두 번째 마운트는 무시
      return;
    }
    didMountRef.current = true;

    // 자동 조인
    joinSession();

    const handleBeforeUnload = () => {
      // 새로고침/탭 닫힘 시: 세션만 정리하고 UI는 부모가 관리
      leaveSession({ fromUnmount: true });
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      // StrictMode 첫 번째 사이클의 클린업 시점
      abortRef.current = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // 개발모드 StrictMode로 인해 여기서 closeVideoChat을 부르면 UI가 닫혀 버림
      // => fromUnmount 옵션으로 UI 닫기/스토어 변경은 하지 않도록 분리
      leaveSession({ fromUnmount: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMainVideoStream = (stream: any) => {
    if (state.mainStreamManager !== stream) {
      setState((prev) => ({
        ...prev,
        mainStreamManager: stream,
      }));
    }
  };

  const deleteSubscriber = (streamManager: any) => {
    const subscribers = [...state.subscribers];
    const index = subscribers.indexOf(streamManager, 0);
    if (index > -1) {
      subscribers.splice(index, 1);
      setState((prev) => ({
        ...prev,
        subscribers,
      }));
    }
  };

  const joinSession = async () => {
    if (isJoiningRef.current) {
      // 이미 조인 중이면 무시
      return;
    }
    if (state.session) {
      // 이미 세션이 있으면 무시
      return;
    }

    isJoiningRef.current = true;
    abortRef.current = false;

    try {
      if (!OVRef.current) {
        OVRef.current = new OpenVidu();
        console.log(
          'Platform detected:',
          (OVRef.current as any).platform?.description
        );
        // @ts-ignore
        console.log('openvidu-browser version:', OpenVidu.version || 'unknown');
      }

      const ov = OVRef.current;
      const session = ov.initSession();
      console.log('[VC] A. session init', state.mySessionId, state.myUserName);

      setState((prev) => ({ ...prev, session }));

      // 이벤트 등록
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
        console.warn(exception);
      });

      // 토큰 받아서 연결
      const token = await getToken();
      if (abortRef.current) return; // 클린업으로 취소된 경우 중단

      await session.connect(token, { clientData: state.myUserName });
      console.log('[VC] B. connected to session', session.sessionId);

      // 퍼블리셔 생성 (OVRef가 null로 바뀌었을 가능성 방어)
      if (!OVRef.current) {
        console.warn('OpenVidu instance disposed before publisher init. Abort.');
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
        // 퍼블리셔 만들고 나서도 언마운트되었으면 정리
        try {
          publisher?.stream?.dispose?.();
        } catch {}
        return;
      }

      await session.publish(publisher);
      console.log('[VC] D. published & ready', session.sessionId);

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
      console.log(
        'There was an error connecting to the session:',
        error?.code,
        error?.message || error
      );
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
      if (mySession) {
        mySession.disconnect();
      }
    } catch (e) {
      console.warn('leaveSession disconnect error:', e);
    }

    // 세션 레퍼런스만 정리 (OVRef는 null로 만들지 않음: StrictMode/재조인 대비)
    setState({
      mySessionId: (videoSessionId || videoRoomId?.toString() || '').toString(),
      myUserName: userInfo?.nickname || 'Participant' + Math.floor(Math.random() * 100),
      session: undefined,
      subscribers: [],
      mainStreamManager: undefined,
      publisher: undefined,
    });

    if (!fromUnmount) {
      // 사용자가 "나가기"를 눌렀을 때만 UI 닫기/콜백 호출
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
      console.error(e);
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
                className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors text-sm"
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
    // 세션ID 로직: store에 있으면 그것 사용
    const sessionId = await createSession(state.mySessionId);
    return await createToken(sessionId);
  }

  async function createSession(_sessionId: string) {
    if (videoSessionId) {
      console.log('기존 세션ID 사용:', videoSessionId);
      return videoSessionId;
    }

    const response = await axios.post(
      'https://i13e202.p.ssafy.io/be/api/sessions',
      { videoRoomId },
      { headers: { 'Content-Type': 'application/json' } }
    );
    console.log('세션발급 성공!:', response.data);
    return response.data; // sessionId
  }

  async function createToken(sessionId: string) {
    const response = await axios.post(
      `https://i13e202.p.ssafy.io/be/api/sessions/${sessionId}/token`,
      {},
      { headers: { 'Content-Type': 'application/json' } }
    );
    console.log('토큰발급 성공!:', response.data);
    return response.data; // token
  }
}
