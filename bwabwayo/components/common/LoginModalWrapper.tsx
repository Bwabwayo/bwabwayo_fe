'use client'

import { useModalStore } from '@/stores/modalStore';
import LoginModal from '@/components/auth/LoginModal';
import { useRouter, useSearchParams } from 'next/navigation';

export default function LoginModalWrapper() {
  const { isLoginModalOpen, closeLoginModal } = useModalStore();
  const router = useRouter();
  const searchParams = useSearchParams();

  // 로그인 성공 시 쿼리 파라미터 제거
  const handleLoginSuccess = () => {
    if (searchParams.get('auth') === 'required') {
      router.replace('/');
    }
    // 기존 로그인 성공 처리(필요시 추가)
    closeLoginModal();
  };

  return (
    <>
      {isLoginModalOpen && (
        <LoginModal
          isOpen={isLoginModalOpen}
          onClose={closeLoginModal}
          onLoginSuccess={handleLoginSuccess}
        />
      )}
    </>
  );
} 