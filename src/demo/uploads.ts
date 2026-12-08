// presigned URL로 PUT한 파일을 메모리에 들고 있다가 /images/complete에서 꺼낸다.
const pending = new Map<string, Blob>()

// 작은 이미지는 data URL로 저장해 새로고침 뒤에도 보이게 하고, 큰 이미지는 이번 세션에서만 보이는 blob URL을 쓴다.
const PERSISTABLE_SIZE = 300 * 1024

export function storeUpload(imageKey: string, file: Blob) {
  pending.set(imageKey, file)
}

function readAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export async function takeUpload(imageKey: string): Promise<string | null> {
  const file = pending.get(imageKey)
  if (!file) return null
  pending.delete(imageKey)
  if (file.size <= PERSISTABLE_SIZE && typeof FileReader !== 'undefined') {
    try {
      return await readAsDataUrl(file)
    } catch {
      // blob URL로 대신한다.
    }
  }
  return URL.createObjectURL(file)
}
