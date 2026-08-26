/** 한국어 */
import type { MessageSchema } from './zh-CN'

const ko: MessageSchema = {
  common: {
    delete: '삭제',
    cancel: '취소',
    save: '저장',
    rename: '이름 변경',
    untitled: '(이름 없음)',
    loading: '불러오는 중…',
  },
  popup: {
    loadingBookmarks: '북마크 불러오는 중…',
    apiUnavailable: '북마크 API를 사용할 수 없습니다 (확장 프로그램 권한을 확인하세요)',
    bookmarkCount: '북마크 {count}개',
    openCanvas: '북마크 캔버스 열기',
  },
  canvas: {
    loading: '불러오는 중…',
    apiUnavailable: '북마크 API를 사용할 수 없습니다. 확장 프로그램에 "bookmarks" 권한이 부여되어 있는지 확인하세요.',
  },
  controls: {
    zoomIn: '확대',
    zoomOut: '축소',
    reset: '초기화',
    fitContent: '내용에 맞추기',
    relayout: '재배치(세로 채우기)',
    shuffle: '섞기',
    deleteConfirmOn: '삭제 확인: 꺼짐 (클릭하여 켜기)',
    deleteConfirmOff: '삭제 확인: 켜짐 (클릭하여 끄기)',
    themeDay: '라이트 모드로 전환',
    themeNight: '다크 모드로 전환',
    language: '언어',
  },
  conn: {
    checking: '확인 중…',
    check: '연결 확인',
    reachable: '접근 가능',
    unreachable: '접근 불가',
    reachableJumped: '접근 가능 · {url}(으)로 이동됨',
    reachableRedirect: '접근 가능 · {url}(으)로 이동',
    batchChecking: '확인 중…',
    batchCheck: '전체 연결 확인',
    checkNoBookmarks: '이 폴더에 확인할 북마크가 없습니다',
    checkResult: '확인 완료: 총 {total}개, 접근 가능 {reachable}, 접근 불가 {unreachable}',
  },
  sidebar: {
    title: '북마크 트리',
    collapseAll: '모두 접기',
    expandAll: '모두 펼치기',
    collapseSidebar: '사이드바 접기',
    expandSidebar: '사이드바 펼치기',
    noData: '북마크 데이터 없음',
  },
  bookmark: {
    editTitle: '제목/URL 편집',
    titlePh: '제목',
    urlPh: 'URL',
    urlEmpty: 'URL은 비어 있을 수 없습니다',
    deleteConfirm: '북마크 "{name}"을(를) 삭제하시겠습니까?',
    skipConfirmLabel: '다음부터 확인 없이 바로 삭제',
  },
  dir: {
    empty: '(빈 폴더)',
    deleteConfirm: '폴더 "{name}"을(를) 삭제하시겠습니까? 폴더 내 {count}개 항목도 함께 삭제됩니다.',
  },
  toast: {
    moveFailed: '"{title}" 이동 실패, 되돌렸습니다',
    moveDirFailed: '폴더 "{title}" 이동 실패, 되돌렸습니다',
    saveFailed: '북마크 저장 실패',
    renameFailed: '폴더 이름 변경 실패',
    deleteFailed: '"{title}" 삭제 실패, 되돌렸습니다',
    deleteDirFailed: '폴더 "{title}" 삭제 실패, 되돌렸습니다',
    createBookmarkFailed: '북마크 생성 실패',
    createDirFailed: '폴더 생성 실패',
  },
}

export default ko
