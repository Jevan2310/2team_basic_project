// 패스키 도우미 (2026-12-18)

// 브라우저 · 기기가 거절하거나 사용자가 취소했을 때 알아듣기 쉬운 말로
export function passkeyErrorText(err) {
  if (err?.name === 'NotAllowedError') return '취소했거나 시간이 지났어요. 다시 해 주세요.';
  if (err?.name === 'InvalidStateError' || err?.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') return '이 기기에는 이미 패스키가 등록돼 있어요.';
  if (err?.name === 'SecurityError') return '이 주소에서는 패스키를 쓸 수 없어요.';
  return err?.message ?? '패스키를 처리하지 못했어요.';
}
