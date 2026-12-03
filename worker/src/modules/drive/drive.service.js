// (임시) 드라이브는 3단계에서 옮긴다
const notYet = () => Promise.reject(Object.assign(new Error('드라이브는 아직 옮기는 중이에요.'), { status: 503 }));
export const findFile = notYet;
export const getContents = notYet;
