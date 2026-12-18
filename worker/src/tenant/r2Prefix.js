// 파일 저장소(R2)를 회사별 폴더로 나누기 (멀티 테넌시, 2026-12-18)
// 기능 코드는 지금처럼 getEnv().FILES.get('avatars/x.png') 로 쓰고, 여기서 앞에 회사 폴더를 붙인다 → c/<회사 코드>/avatars/x.png
// 첫 회사(TechUP)는 멀티 테넌시 전부터 있던 파일이 폴더 없이 저장돼 있어서 prefix 를 비운다 (tenant/companies.js LEGACY)
// 기능 코드가 쓰는 것은 get · put · delete 뿐 (2026-12-18 기준). 새 메서드를 쓰게 되면 여기에도 추가
export function prefixedBucket(bucket, prefix) {
  if (!bucket || !prefix) return bucket;
  const k = (key) => `${prefix}${key}`;
  return {
    get: (key, opts) => bucket.get(k(key), opts),
    head: (key) => bucket.head(k(key)),
    put: (key, value, opts) => bucket.put(k(key), value, opts),
    delete: (keys) => bucket.delete(Array.isArray(keys) ? keys.map(k) : k(keys)),
  };
}
