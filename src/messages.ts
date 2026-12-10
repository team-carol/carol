// 봇이 출력하는 사용자 대면 문구의 단일 카탈로그.
//
// 여기 있는 값이 "기본값"이고, 운영 중에는 /관리 페이지에서 키별로 덮어쓸 수 있다
// (bot_messages 테이블). 오버라이드가 없으면 항상 이 기본값이 쓰인다.
//
// 자리표시자는 {name} 형태로 쓴다. 허용 목록은 기본값에서 자동으로 추출되므로
// 키마다 따로 선언하지 않는다 — 오버라이드가 기본값에 없는 변수를 쓰면 거부된다.
//
// 슬래시 명령의 이름·설명은 기동 시 Discord에 등록되는 값이라 런타임 변경이
// 불가능하다. 그래서 여기 넣지 않는다.

export const MESSAGES = {
  // ── 공통 ────────────────────────────────────────────────────────────────
  // maishift 공식 API 에 엔드포인트가 아직 없어 꺼 둔 기능(src/maishift/features.ts)
  "common.featurePaused": "이 기능은 maishift 공식 API 지원을 기다리고 있어 잠시 사용할 수 없습니다.",
  // maishift API 이용 한도(앱 전체 분당 120단위)를 넘었을 때
  "common.rateLimited": "지금 maishift 조회 요청이 많아 처리할 수 없습니다. {minutes}분 뒤에 다시 시도해 주세요.",
  "common.selfNotRegistered":
    "maishift 계정이 연동되어 있지 않습니다. `/마이시프트 연동`으로 먼저 연동해 주세요.\n계속해서 해당 메시지가 출력되면 잠시 후 다시 시도해 주세요.",
  "common.selfMaishiftPrivate": "maishift 프로필이 비공개로 설정되어 있습니다.",
  "common.otherMaishiftPrivate": "{user} 님은 maishift 프로필을 비공개로 설정했습니다.",
  "common.selfRegionMissing": "현재 maishift에 {server} 기록이 없습니다.",
  "common.otherRegionMissing": "{user} 님은 maishift에 {server} 기록이 없습니다.",
  "common.otherNotRegistered": "{user} 님은 아직 maishift 계정을 연동하지 않았습니다.",
  "common.noBookmarklet": "해당 기능은 캐롤봇 추가 북마클릿 실행이 필요합니다. `/북마클릿`으로 설치한 뒤 maimai DX NET에서 실행해 주세요.",
  "common.needCarolBookmarklet": "해당 기능은 캐롤봇 추가 북마클릿 실행이 필요합니다. `/북마클릿`으로 설치한 뒤 maimai DX NET에서 실행해 주세요.",
  "common.adminGuildOnly": "해당 서버에서는 이 명령어를 사용할 수 없습니다.",
  // 공개 기록 결과 맨 위 작은 글씨 한 줄(누구의 기록인지). {user} 는 멘션(알림은 가지 않음).
  "common.targetLine": "-# {user} 님의 기록",
  "circle.targetLine": "-# {user} 님의 서클",

  // ── /레이팅표 ───────────────────────────────────────────────────────────
  "ratingImage.noRecords": "maishift에 레이팅 기록이 없습니다.",
  "ratingImage.snapshotNotice": "- {date} 기준 레이팅표",
  "ratingImage.snapshotMissing": "{date} 이전의 레이팅표 기록이 없습니다. 조회 가능한 범위는 다음과 같습니다.\n```{first} ~ {last}```",
  "ratingImage.snapshotNone": "아직 저장된 레이팅표 기록이 없습니다.",
  "ratingImage.snapshotBadDate": "날짜는 YYYY-MM-DD 형식으로 입력해주세요. (예: 2026-09-03)",
  "ratingImage.snapshotGameUnsupported": "과거 날짜 조회는 maimai DX만 지원합니다.",
  "ratingImage.snapshotFailed": "maishift에서 이전 기록을 불러오는데 실패했습니다. 잠시 뒤에 다시 시도해 주세요.",
  "ratingImage.pastPrivateSelf": "maishift에서 이전 기록 공개 설정이 꺼져 있어 과거 레이팅표를 볼 수 없습니다.",
  "ratingImage.pastPrivate": "{user} 님은 maishift에서 이전 기록을 공개하지 않았습니다.",
  "photo.title": "## {name} 님의 사진관\n{user} ✦ 사진 종류를 고르고 `만들기` 버튼을 누르세요.",
  "photo.titleNotRegistered": "## 사진관\n{user} ✦ {notice}",
  "photo.kindHeading": "### 사진 종류",
  "photo.kindPlaceholder": "만들 사진을 선택하세요",
  "photo.ratingTypeHeading": "### 레이팅 종류",
  "photo.ratingType.maimai": "maimai DX",
  "photo.ratingType.future": "미래시",
  "photo.ratingType.srating": "S-레이팅",
  "photo.ratingType.game": "{game} 변환",
  "photo.dateHeading": "### 날짜",
  "photo.dateLatest": "최신",
  "photo.dateToday": "오늘",
  "photo.dateInput": "직접 입력…",
  "photo.dateModalTitle": "날짜 입력",
  "photo.dateModalLabel": "날짜 (YYYY-MM-DD)",
  "photo.periodHeading": "### 기간",
  "photo.userHeading": "### 유저",
  "photo.userPlaceholder": "사진을 볼 유저를 선택하세요",
  "photo.make": "{kind} 만들기",
  "photo.kind.profile": "프로필",
  "photo.kind.rating": "레이팅표",
  "photo.kind.history": "히스토리",
  "photo.kind.achievement": "성과",
  "photo.kind.stamp": "스탬프",
  "photo.kind.circle": "서클",
  "ratingImage.futureNotice": "- {version} 기준 미래시 레이팅표입니다. (기존 {rating})",
  "ratingImage.futureNone": "현재 미래시가 존재하지 않습니다.",
  "ratingImage.futureWithDate": "미래시는 date 옵션과 함께 실행될 수 없습니다.",
  "ratingImage.futureFailed": "maishift에서 미래시를 불러오는데 실패했습니다. 잠시 뒤에 다시 시도해 주세요.",
  "ratingImage.sRatingNoData": "S-레이팅을 계산할 디럭스코어 기록이 없습니다.",
  "ratingImage.renderFailed": "이미지 생성에 실패했습니다.",

  // ── /보면 (simai 채보 플레이어) ─────────────────────────────────────────
  "chart.tooLarge": "파일이 너무 큽니다. (최대 2MB)",
  "chart.notText": "텍스트 파일(txt)을 올려주세요.",
  "chart.downloadFailed": "첨부 파일을 읽지 못했습니다. 다시 시도해주세요.",
  "chart.parseFailed": "채보를 해석하지 못했습니다. simai 형식의 파일이 맞는지 확인해주세요.",
  "chart.noChart": "파일에서 채보(`&inote_N=`)를 찾지 못했습니다.",
  "chart.emptyChart": "해당 난이도에 노트가 없습니다.",
  "chart.diffMissing": "이 파일에는 {want} 채보가 없습니다. 파일에 존재하는 난이도는 다음과 같습니다: {has}",
  "chart.quota": "올릴 수 있는 채보는 최대 {max}개까지입니다. 업로드 된 채보는 30일 뒤 자동으로 삭제됩니다.",
  "chart.saveFailed": "채보 저장에 실패했습니다. 잠시 후 다시 시도해주세요.",
  "chart.untitled": "(제목 없음)",
  "chart.openLink": "[브라우저에서 재생]({url})",
  "chart.playButton": "브라우저에서 재생",
  "chart.activityButton": "디스코드에서 보기",
  "chart.activityUnavailable": "지금은 디스코드 안에서 볼 수 없습니다. \"브라우저에서 재생\"을 눌러 주세요.",
  "chart.activityFailed": "디스코드 안에서 플레이어를 열지 못했습니다. 음성 채널에서 다시 눌러 보거나 \"브라우저에서 재생\"을 눌러 주세요.",
  "chart.externalButton": "▶ 외부출력",
  "chart.title": "### {title}{kind}",
  "chart.artist": "-# {artist}",
  "chart.version": "-# {version}",
  "chart.level": "{diff} {level}",
  "chart.info": "BPM {bpm} / {length} / {measures}마디",
  "chart.bpmGuess": "{bpm} (추정)",
  "chart.notes": "**{total}** 노트 / DX 스코어 {dxScore}",
  "chart.notesBreakdown": "-# TAP {tap} / HOLD {hold} / SLIDE {slide} / TOUCH {touch} / BREAK {break}",
  "chart.lossTap": "-# TAP GREAT -{loss}%",
  "chart.lossBreak": "-# BREAK 75% -{p75}% \n-# BREAK 50% -{p50}%",
  "chart.myRecord": "{user} 기록 **{achievement}** {marks}",
  "chart.myRecordNone": "{user} 기록 —",
  "chart.previewRange": "미리보기 {from}부터 {sec}초",
  "chart.diffUnknown": "난이도 미상",
  "chart.bpmAssumedNote": "파일에 BPM 표기가 없어 실제 속도와 다를 수 있습니다.",
  "chart.footer": "{user} 님이 올린 채보 (30일 보관)",
  "chart.videoButton": "영상 만들기",
  "chart.videoRendering": "영상을 렌더하고 있습니다. 곡 길이에 따라 1~3분 이상 소요될 수 있습니다.\n완료되면 이 메시지에 링크가 올라옵니다.",
  "chart.videoQueued": "영상 렌더를 대기하고 있습니다.({n}개 남음).\n완료되면 이 메시지에 링크가 올라옵니다.",
  "chart.videoAttached": "**{title}** / 400px 60fps / 가이드음 포함",
  "chart.videoTooBig": "파일이 커서 링크로 대체되었습니다.\n[영상 보기]({url}) / 400px 60fps / 가이드음 포함",
  "chart.videoFailed": "영상 생성에 실패했습니다. 잠시 후 다시 시도해주세요.",
  "chart.footerRegistry": "등록된 채보",
  "chart.footerSource": "채보 출처: {source}",
  "chart.sourceCredit": "채보: [{designer}]({url})",
  "chart.needInput": "재생할 채보를 골라주세요. `곡명` 에 곡 이름을 입력하거나, `파일` 로 maidata.txt 를 올리면 됩니다.",
  "chart.bothInput": "`곡명` 과 `파일` 중 하나만 지정해주세요.",
  "chart.unavailable.not-found": "채보를 찾지 못했습니다. 목록에서 골라주세요.",
  "chart.unavailable.no-data": "목록에는 존재하지만 아직 데이터가 없는 채보입니다.",
  "chart.unavailable.no-permission": "현재 이용할 수 없는 기능입니다.",

  // ── /공지설정 · 공지 폴링 ───────────────────────────────────────────────
  "news.sourceJp": "maimai でらっくす 공식 (japan ver.)",
  "news.untitled": "(제목 없음)",
  "news.titleKo": "{title}",
  "news.viewOriginal": "원문 보기",
  "news.viewTranslated": "번역 보기",
  "news.machineTranslated": "기계 번역된 내용입니다.",
  "news.truncated": "…\n\n(내용이 길어 잘렸습니다. [원문 보기]({url}))",
  "news.detailExpired": "보관 기간이 지난 공지입니다. 임베드 제목의 링크로 원문을 확인해주세요.",
  "news.detailEmpty": "본문을 가져오지 못했습니다. [원문 보기]({url})",
  "news.translationPending": "번역을 준비 중입니다. 잠시 후 다시 눌러주세요. [원문 보기]({url})",
  "newsSettings.title": "공지 알림 설정",
  "newsSettings.jpField": "내수판 (info-maimai.sega.jp)",
  "newsSettings.intlField": "국제판 (maimai.sega.com)",
  "newsSettings.off": "꺼짐",
  "newsSettings.set": "{source} 공지를 {channel} 에 올립니다.",
  "newsSettings.cleared": "{source} 공지 알림을 껐습니다.",
  "newsSettings.notSet": "설정되어 있지 않습니다.",
  "newsSettings.badChannel": "봇이 글을 쓸 수 있는 텍스트 채널을 지정해주세요.",
  "newsSettings.hint": "채널을 지정하면 켜지고, `해제` 옵션으로 끕니다. 새 공지만 올라가며 과거 공지는 올리지 않습니다.",

  // ── 서버 입장 인사·캐롤봇 공지 채널 (src/bot/welcome.ts) ─────────────────
  // {start}·{help} 는 누르면 입력창에 들어가는 명령 멘션, {channel} 은 채널 멘션.
  "welcome.title": "## 안녕하세요, 캐롤봇입니다!",
  "welcome.body": "maimai DX 프로필, 레이팅표, 그날의 성과를 이 서버에서 바로 볼 수 있게 도와 드립니다.\n{start} 명령으로 maishift 아이디를 연동하면 바로 쓸 수 있고, 명령어 설명은 {help} 에 모아 두었습니다.",
  "welcome.announce.followed": "📢 **캐롤봇 공지**\n업데이트와 점검 소식이 {channel} 에 올라오도록 캐롤봇 공지 채널과 연결해 두었습니다.",
  "welcome.announce.needPermission": "📢 **캐롤봇 공지**\n업데이트와 점검 소식을 받으려면 캐롤봇에 **웹후크 관리** 권한이 필요합니다. 권한을 준 뒤 아래 버튼으로 공지 받을 채널을 골라 주세요.",
  "welcome.announce.failed": "📢 **캐롤봇 공지**\n캐롤봇 공지 채널과 연결하지 못했습니다. 아래 버튼으로 다시 연결할 수 있습니다.",
  "welcome.announce.off": "📢 **캐롤봇 공지**\n지금은 캐롤봇 공지를 받는 채널이 없습니다. 아래 버튼으로 다시 받을 수 있습니다.",
  "welcome.moveButton": "공지 채널 옮기기·끄기",
  "welcome.chooseButton": "공지 받을 채널 고르기",
  "welcome.createButton": "캐롤봇 채널 만들기",
  "welcome.adminHint": "-# 버튼은 서버 관리 권한이 있는 분만 누를 수 있습니다.",
  "welcome.adminOnly": "서버 관리 권한이 있는 분만 공지 설정을 바꿀 수 있습니다.",
  "welcome.disabled": "지금은 연결할 캐롤봇 공지 채널이 없습니다.",
  "welcome.busy": "공지 설정을 처리하는 중입니다. 잠시 뒤 다시 시도해 주세요.",
  "welcome.panelTitle": "### 캐롤봇 공지 채널",
  "welcome.panelFollowed": "지금은 {channel} 에 공지가 올라옵니다. 옮길 채널을 고르거나 공지를 끌 수 있습니다.",
  "welcome.panelNone": "지금은 공지를 받는 채널이 없습니다. 공지를 받을 채널을 골라 주세요.",
  "welcome.pickPlaceholder": "공지를 받을 채널",
  "welcome.offButton": "공지 끄기",
  "welcome.moved": "이제 캐롤봇 공지가 {channel} 에 올라옵니다.",
  "welcome.already": "캐롤봇 공지는 이미 {channel} 에 올라오고 있습니다.",
  "welcome.turnedOff": "캐롤봇 공지 받기를 껐습니다. 다시 받으려면 인사 메시지의 버튼으로 채널을 골라 주세요.",
  "welcome.notFollowing": "지금은 캐롤봇 공지를 받는 채널이 없습니다.",
  "welcome.needWebhookPerm": "캐롤봇에 {channel} 채널의 **웹후크 관리** 권한이 없어 공지를 연결할 수 없습니다. 서버 설정 → 역할에서 캐롤봇 역할에 권한을 준 뒤 다시 시도해 주세요.",
  "welcome.needWebhookPermGuild": "캐롤봇에 **웹후크 관리** 권한이 없어 공지 연결을 바꿀 수 없습니다. 서버 설정 → 역할에서 캐롤봇 역할에 권한을 준 뒤 다시 시도해 주세요.",
  "welcome.needChannelPerm": "캐롤봇 채널을 만들려면 캐롤봇에 **채널 관리** 권한이 필요합니다. 서버 설정 → 역할에서 캐롤봇 역할에 권한을 준 뒤 다시 시도해 주세요.",
  "welcome.followFailed": "캐롤봇 공지 채널과 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  "welcome.createFailed": "채널을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  "welcome.badChannel": "공지는 텍스트 채널이나 공지 채널로만 받을 수 있습니다.",
  "welcome.created": "{channel} 채널을 만들고 캐롤봇 공지를 그쪽으로 옮겼습니다.",
  "welcome.reused": "만들어 둔 {channel} 채널로 캐롤봇 공지를 옮겼습니다.",
  // 디스코드 채널 이름 규칙(소문자, 띄어쓰기 대신 -)을 따른다.
  "welcome.channelName": "캐롤봇-공지",
  "welcome.channelTopic": "캐롤봇 업데이트와 점검 소식이 올라오는 채널입니다.",
  // 서버 감사 로그에 남는 이유
  "welcome.auditFollow": "캐롤봇 공지 채널 팔로우",
  "welcome.auditUnfollow": "캐롤봇 공지 채널 팔로우 해제",
  "welcome.auditCreate": "캐롤봇 공지 채널 만들기",

  // ── /도움말 (src/bot/commands/help.ts) ──────────────────────────────────
  // 명령 줄은 {command}(누르면 입력창에 들어가는 멘션) + {description}(/관리 → 명령어의 설명).
  "help.title": "## 캐롤봇 도움말",
  "help.intro": "처음이라면 {start} 명령으로 maishift 아이디를 연동해 주세요. 명령어를 누르면 입력창에 바로 들어갑니다.",
  "help.group.start": "### 시작하기",
  "help.group.records": "### 기록 보기",
  "help.group.songs": "### 곡 고르기",
  "help.group.server": "### 서버와 그 밖",
  "help.row": "{command} {description}",

  // ── 공통 (서버/권한) ────────────────────────────────────────────────────
  "common.guildOnly": "서버에서만 사용 가능합니다.",
  "common.guildAdminOnly": "서버 관리자만 사용 가능합니다.",

  // ── /설정 ───────────────────────────────────────────────────────────────
  "settings.title": "⚙️ 웹 설정",
  "settings.currentServerField": "현재 서버",
  "settings.manageField": "설정 페이지에서 관리",
  "settings.manageBody": "캐롤봇의 개인 설정을 웹에서 관리할 수 있습니다. 프로필, 친구 코드, 이전 기록 공개 여부는 maishift 설정을 따릅니다.",
  "settings.termsField": "이용약관",
  "settings.termsBody": "추가 북마클릿 사용 책임과 면책 조항은 이용약관에서 확인할 수 있습니다.",
  "settings.openButton": "웹 설정 열기",
  "settings.termsButton": "이용약관",

  // ── /게임설정 ────────────────────────────────────────────────────────────
  "circle.private": "{user} 님은 서클 정보를 비공개로 설정했습니다.",
  "circle.notCollected": "아직 서클 정보가 없습니다.",
  "circle.otherNotCollected": "{user} 님은 아직 서클 정보가 없습니다.",
  "circle.none": "가입한 서클이 없습니다.",
  "circle.otherNone": "{user} 님은 가입한 서클이 없습니다.",
  "circle.privateSelfNote": "서클 공개가 꺼져 있습니다. `/설정`에서 바꿀 수 있습니다.",
  "circle.codeField": "서클 코드",
  "circle.colorField": "서클 색상",
  "circle.progressField": "이번 달 진행도",
  "circle.progressValue": "**{stage}**",
  "circleColor.rainbow": "Rainbow",
  "circleColor.gold": "Gold",
  "circleColor.silver": "Silver",
  "circleColor.bronze": "Bronze",
  "circleColor.purple": "Purple",
  "circleColor.red": "Red",
  "circleColor.yellow": "Yellow",
  "circleColor.green": "Green",
  "circleColor.white": "White",
  "circle.memberField": "멤버",
  "circle.memberValue": "{count}/{max}명",
  "circle.pointField": "{month}월 서클 포인트",
  "circle.pointValue": "**{points} PT**\n{reset}",
  "circle.resetDays": "초기화까지 D-{days}",
  "circle.resetToday": "초기화까지 D-DAY",
  "circle.rankField": "포인트 순위",
  "circle.rankValue": "**{rank}위**\n{updated} 갱신\n⠀",
  "circle.rewardField": "다음 보상",
  "circle.rewardValue": "{points} PT 남음",
  "circle.challengeField": "서클 챌린지",
  "circle.challengeValue": "**{title}** / {artist}\n달성률 **{achievement}**",
  "circle.forecastField": "다음 주 과제곡 예고",
  "circle.forecastUnknown": "재킷으로 곡을 찾지 못했습니다.",
  "circle.membersButton": "멤버 포인트",
  "circle.challengeButton": "서클 챌린지",
  "circle.membersTitle": "{name} 멤버 포인트",
  "circle.memberLine": "{rank}. **{name}** · __**{points} PT**__ · {rating} {leader}",
  "circle.leaderMark": "👑 ",
  "circle.membersMissing": "멤버 목록을 가져오지 못했습니다.",
  "maishift.linked": "maishift **{handle}** 계정을 연동했습니다. ({name} ✦ {rating})\n이제 캐롤봇에서 해당 계정의 maishift 기록을 사용합니다. maishift에 새 기록을 올리면 몇 분 안에 반영됩니다.",
  "maishift.unlinked": "maishift **{handle}** 계정 연동을 해제했습니다. maishift 기록으로 만든 성과와 목표 진행률도 삭제했습니다.",
  "maishift.notLinked": "연동된 maishift 계정이 없습니다.",
  "maishift.invalidHandle": "maishift 아이디 형식이 올바르지 않습니다. 프로필 주소(maimai.shiftpsh.com/profile/아이디)의 아이디를 입력해 주세요.",
  "maishift.notFound": "maishift에서 **{handle}** 아이디를 찾지 못했습니다. 아이디와 {server} 지역 기록이 있는지 확인해 주세요.",
  "maishift.privateOnLink": "maishift **{handle}** 프로필이 비공개로 설정되어 있어 연동할 수 없습니다. maishift 설정에서 개인 성과 페이지를 공개한 뒤 다시 시도해 주세요.",
  "maishift.unavailable": "maishift에서 정보를 가져오는 데 실패했습니다. 잠시 후 다시 시도해 주세요.",
  "maishift.credit": "maishift 제공",
  "circle.footer": "{player} ✦ {server} ✦ 마지막 동기화 {synced}",

  "gameOptions.title": "🎮 게임 설정",
  "gameOptions.description": "maimai DX NET 게임 옵션을 확인하고, 옵션 프리셋을 만들거나 편집할 수 있습니다. 프리셋을 게임에 적용할 때는 페이지에 안내된 옵션 프리셋 북마클릿을 DX NET에서 실행합니다.",
  "gameOptions.currentField": "가져온 현재 설정",
  "gameOptions.currentLine": "{server} ✦ {time} 기준",
  "gameOptions.currentNone": "아직 가져온 설정이 없습니다. 캐롤봇 추가 북마클릿을 실행하면 현재 설정이 함께 저장됩니다.",
  "gameOptions.presetField": "옵션 프리셋",
  "gameOptions.presetValue": "{count}/{max}개 저장됨",
  "gameOptions.openButton": "게임 설정 열기",

  // ── /상태 ───────────────────────────────────────────────────────────────
  "status.title": "서버 상태",
  "status.ping": "핑",
  "status.uptime": "가동 시간",
  "status.version": "버전",
  "status.userCount": "등록 유저",
  "status.userCountValue": "{count}명",
  "status.lastSync": "마지막 동기화",

  // ── /운세 (src/fortune.ts) ──────────────────────────────────────────────
  "fortune.noSongs": "오늘의 운세를 만들 곡을 찾지 못했습니다. 곡 데이터를 다시 불러와 주세요.",
  // 레이팅 구간 이름(게임 레이팅 단계 기준 6구간, 2026-12-08 사용자 요청 — 무지개·무지개(극)은 별 단계를 합치고 동 미만은 동에 넣음)
  "fortune.tier.hyper": "무지개(극)",
  "fortune.tier.rainbow": "무지개",
  "fortune.tier.platinum": "백금",
  "fortune.tier.gold": "금",
  "fortune.tier.silver": "은",
  "fortune.tier.bronze": "동",
  "fortune.range.between": "레이팅 {min} ~ {max}",
  "fortune.range.above": "레이팅 {min} 이상",
  "fortune.range.below": "레이팅 {max} 미만",
  "fortune.levels": "상수 {low} ~ {high}",
  // 카드 위: 구간 운세(src/fortune.ts fortuneLuck — 같은 날 같은 구간이면 모두 같다). 가운뎃점(·)은 쓰지 않는다(2026-12-07 사용자 요청).
  // 오하아사 봇 카드를 참고해(2026-12-08 사용자) 덩어리마다 빈 줄로 나누고 이름표는 인용 막대(>)·굵게. 날짜·레이팅 범위는 넣지 않는다(같은 날 사용자 요청).
  // {tier} 는 구간 이름, {rank} 는 그날 구간 등수(1~6, 같은 날이면 모두에게 같다 — 2026-12-08 사용자 요청으로 종합운 별점 대신)
  "fortune.cardTitle": "### 오늘의 레이팅 구간별 운세",
  "fortune.tierLine": "> **{tier}**",
  "fortune.rank": "**{rank}위**",
  // 럭키 아이템과 조심할 것 문장 앞에 붙는 모양. {text} 는 관리 페이지 "운세 문장" 탭의 문장(src/fortuneTexts.ts) — 한마디와 문장 자체는
  // 거기서 고치고 개수도 바꾼다(2026-12-08 사용자 요청). 행운의 곡에 알 수 있는 특징이 없으면 조심할 것 줄은 빠진다
  "fortune.luckLine.button": "🍀\n> {text}",
  "fortune.luckLine.color": "🎨\n> {text}",
  "fortune.luckLine.caution": "⚠️\n> {text}",
  // 조심할 것: 행운의 곡에 mai-notes 태그가 없을 때 노트 수로 본 특징(src/fortune.ts chartCaution)
  "fortune.caution.dense": "몰아치는 물량",
  "fortune.caution.long": "길게 이어지는 후반",
  "fortune.caution.slide": "많은 슬라이드",
  "fortune.caution.touch": "터치 노트",
  "fortune.caution.break": "BREAK",
  "fortune.caution.hold": "홀드 떼는 타이밍",
  "fortune.caution.bpmChange": "BPM 변화",
  "fortune.caution.fast": "빠른 BPM",
  // 행운의 곡(그 구간 레벨대 보면 하나). 곡 제목 위 한 줄
  "fortune.luckySong": "🎵  오늘의 행운의 곡",
  // 행운의 곡 작은 글씨 줄: 곡 옆에는 BPM / 노트 수 / 길이, 미리보기 아래에는 특징(태그면 끝에 출처)
  "fortune.facts": "-# {facts}",
  "fortune.traitCredit": "{trait}",
  // 조심할 것에만 태그를 썼을 때(운영자 한마디가 있어 특징 줄이 없을 때) 맨 아래에 붙는 출처
  "fortune.tagCredit": "태그 출처 mai-notes",
  // 행운의 곡에서 성과를 냈을 때(fortune_clears). {fc} 는 새로 얻은 FC/AP 마크(없으면 빈칸)
  "fortune.cleared": "🎉 **행운의 성과!** {before}% → {after}% {fc}",
  "fortune.clearedSame": "🎉 **행운의 성과** {after}% {fc}",
  "fortune.clearStats": "-# 행운의 곡 누적 {total}회, {streak}일 연속 달성",
  // "구간별 운세" 버튼 → 누른 사람에게만 6구간 목록, 한 구간 한 줄. 이모지 없이 글자만(모바일 줄바꿈 때문에, 사용자 요청).
  // /검색 처럼 열을 맞춘다: {rating} 은 그 구간의 시작 레이팅(오른쪽 정렬), {constant} 는 상수(뒤를 채움), 곡명은 맨 끝(길면 줄임).
  // {kind} 는 ST 또는 DX
  "fortune.tiersButton": "구간별 운세",
  // 카드 아래 드롭다운(오하아사 봇의 "다른 별자리 운세 보기"처럼). 고르면 고른 사람에게만 그 구간 카드.
  // 항목 설명: {range} 는 레이팅 범위, {rank} 는 그날 등수
  "fortune.otherTiers": "다른 구간 운세 보기",
  "fortune.tierOption": "{range}, {rank}위",
  // 카드의 외부 출력 옆 버튼. 누른 사람의 기록으로 행운의 곡 /검색 결과를 채널에 띄운다(/서클 "서클 챌린지" 버튼처럼)
  "fortune.songButton": "행운의 곡",
  "fortune.tiersTitle": "### 구간별 행운의 곡\n-# {date}\n-# 레이팅 / 난이도 / 제목",
  "fortune.tiersRow": "{rating} {constant} {title} [{kind}]",
  "fortune.expired": "그날의 운세는 더 이상 볼 수 없습니다. `/운세`로 오늘의 운세를 확인해 주세요.",
  // 행운의 곡 특징(운영자가 쓴 한마디가 없을 때, src/fortune.ts chartTrait): 태그가 있으면 태그, 없으면 노트 수로 본 특징 하나
  "fortune.auto.lengthMinSec": "{min}분 {sec}초",
  "fortune.auto.lengthSec": "{sec}초",
  // {tags} 는 "연타, 트릴" 처럼 한국어 이름(/관리 → 이름 번역 "보면 태그"), {ga} 는 이/가
  "fortune.trait.tags": "{tags}",
  "fortune.trait.dense": "초당 노트 {nps}개의 물량 보면",
  "fortune.trait.long": "{length}동안 이어지는 긴 곡",
  "fortune.trait.slide": "슬라이드가 {pct}%인 보면",
  "fortune.trait.touch": "터치 노트가 {count}개인 보면",
  "fortune.trait.break": "BREAK가 {count}개인 보면",
  "fortune.trait.hold": "홀드가 많은 보면",
  "fortune.trait.bpmChange": "BPM이 바뀌는 보면",
  "fortune.trait.fast": "빠른 곡",

  // ── /레이팅계산기 ─────────────────────────────────────────────────────────
  "ratingcalc.title": "레이팅 계산기",
  "ratingcalc.inputField": "입력",
  "ratingcalc.songRatingField": "레이팅 점수",
  "ratingcalc.totalField": "총합 레이팅 변화",
  "ratingcalc.noProfile": "프로필이 등록되어 있지 않아 레이팅 변환은 계산되지 않습니다.",
  "ratingcalc.currentField": "DX 레이팅",
  "ratingcalc.asNewField": "신곡으로 획득 시",
  "ratingcalc.asOldField": "구곡으로 획득 시",
  "ratingcalc.noChange": "변화 없음",
  "ratingcalc.footer": "DX 레이팅은 실제 데이터와 다를 수 있습니다.",

  // ── /검색 ───────────────────────────────────────────────────────────────
  "search.failed": "검색에 실패했습니다.",

  // ── /성과 ───────────────────────────────────────────────────────────────
  "achievement.pastPrivate": "{user} 님은 maishift에서 이전 기록을 공개하지 않아 성과를 볼 수 없습니다.",
  "achievement.renderFailed": "성과 이미지 생성에 실패했습니다.",
  "achievement.loadFailed": "성과 데이터를 불러오지 못했습니다.",
  // 최근 플레이 기록(50곡)에서 찾지 못한 성과 — 동기화 전에 50곡 넘게 플레이한 경우
  // 플레이 시각을 모르는 성과(캐롤봇 추가 북마클릿 기록에 없음)는 maishift 업로드 시각으로 적는다.
  "achievement.uploadedAt": "{time} 업로드",

  // ── /북마클릿 ───────────────────────────────────────────────────────────
  "bookmarklet.title": "🔖 캐롤봇 추가 북마클릿 설치",
  "bookmarklet.openButton": "설치 가이드 열기",
  "bookmarklet.body":
    "프로필 및 기록은 maishift에서 가져옵니다(`/마이시프트 연동`).\n서클, 지방, 게임 설정 프리셋과 같은 기능을 사용하려면 캐롤봇 추가 북마클릿을 설치하세요.\n\n아래 버튼을 눌러 설치 가이드 페이지를 여세요.\n\n**PC** — 초록색 링크를 북마크바로 드래그\n**모바일** — 복사 버튼 → 북마크에 붙여넣기",

  // ── 프로필 임베드 ───────────────────────────────────────────────────────
  "embed.noTrophy": "칭호 없음",
  "embed.noName": "이름 없음",
  "embed.profileBody": "**{name}**  ✦  **{rating}**\n플레이 {play}/{total}회{stars}",
  "embed.profileFooter": "서버: {server}  ✦  마지막 동기화: {synced}",
  "embed.friendCodeField": "친구 코드",
  "embed.nextTierField": "다음 단계",
  "embed.nextTierValue": "{tier}까지 {left}",
  "embed.circleField": "서클",
  "embed.rankField": "레이팅 순위",
  "embed.rankValue": "상위 {percent}% (최근 {days}일 maishift 이용자 {players}명 중)",
  "embed.prev": "◀ 이전",
  "embed.next": "다음 ▶",
  "embed.share": "#{index} 공유",

  // ── 최근 플레이 ─────────────────────────────────────────────────────────
  "recent.empty": "기록 없음",
  "recent.achievementField": "달성률",
  "recent.dateField": "플레이일",

  // ── 지방(맵) ────────────────────────────────────────────────────────────
  "map.eventArea": "이벤트 지방",
  "map.normalArea": "일반 지방",
  "map.progress": "진행도: {value}",
  "map.distance": "거리: {value}",
  "map.reward": "보상: {value}",
  "map.unnamedArea": "이름 없는 지방",
  "map.areaFallback": "지방",
  "map.footer": "{server}  ✦  {index} / {total}  ✦  마지막 동기화: {synced}",
  "map.empty": "지방 진행도 없음\n캐롤봇 추가 북마클릿을 다시 실행하면 업데이트됩니다.",
  "map.shareButton": "공유 ✦ {area}",

  // ── 검색 결과 ───────────────────────────────────────────────────────────
  "searchResult.empty": "\"{query}\"{type} 검색 결과 없음",
  // 카드 위 머리말 한 줄. {user} 는 기록 대상 멘션(알림은 가지 않음).
  "searchResult.author": "-# \"{query}\"{type} 에 대한 검색 결과 ({user})",
  "searchResult.title": "### {title}{kind}",
  // 제목 아래 아티스트(작은 글씨). 아티스트를 모르면 이 줄은 빠진다.
  "searchResult.artist": "-# {artist}",
  "searchResult.regionExclusive": "{version} 전용",
  // 검색 결과 점수표 한 줄. {diff} 난이도 이모지, {constant} 상수, {achievement} 달성률, {marks} 랭크·FC/AP·FS/FDX·DX ✦ 이모지,
  // {link} 그 난이도의 "채보 보기" 링크(searchResult.chartLink, 채보가 없으면 빈 값)
  "searchResult.row": "{diff} {constant} | **{achievement}**  {marks}{link}",
  // 플레이하지 않은 난이도
  "searchResult.rowNotPlayed": "{diff} {constant} ✦ —{link}",
  "searchResult.badgeRow": "{diff}  {constant}{link}\n{achievement} {marks}",
  "searchResult.badgeRowNotPlayed": "{diff}  {constant}{link}\n—",
  // 점수표 난이도 줄 끝의 보면 플레이어(디스코드 Activity) 링크. 주소를 <> 로 감싸 링크 미리보기 카드를 끈다.
  "searchResult.chartLink": "[채보 보기](<{url}>)",
  "searchResult.externalButton": "▶ 외부출력",
  // 지역 뒤에 붙는 버전·장르. 버전은 지역과 같은 줄, 장르는 다음 줄(글 높이를 재킷 썸네일에 맞춘 줄 수)
  "searchResult.genreSuffix": "\n{genre}",
  "searchResult.versionSuffix": " ✦ {version}",
  "searchResult.versionPosition": "{version} ✦ {position}",
  "searchResult.detailButton": "상세 보기",
  // 페이지 버튼 줄 끝의 간단히 보기 버튼(결과가 2페이지 이상일 때만). 간단히 보기 = 곡마다 번호·제목·ST/DX·아티스트 작은 카드
  "searchResult.compactButton": "간단히 보기",
  // 간단히 보기에서 곡 카드 아래 버튼. 누르면 그 곡 하나의 카드(기록·점수표)로 바뀐다
  "searchResult.openButton": "자세히 보기",
  // 간단히 보기 곡 카드. {index} 전체 결과 안 번호, {kind} ST/DX 배지(앞에 공백 포함). 아래에 아티스트(searchResult.artist)가 붙는다.
  "searchResult.compactRow": "**{index}. {title}**{kind}",
  "searchResult.expired": "검색이 만료되었습니다. 다시 검색해 주세요.",
  "stamp.empty": "maishift에 스탬프 카드 정보가 없습니다.",
  "stamp.failed": "maishift에서 스탬프 카드를 불러오지 못했습니다. 잠시 뒤에 다시 시도해 주세요.",
  "trackDetail.expired": "검색이 만료되었습니다. 다시 검색해 주세요.",
  "trackDetail.noTrack": "maishift에서 해당 보면의 정보를 찾지 못했습니다.",
  "trackDetail.failed": "곡 상세 정보를 불러오지 못했습니다. 잠시 뒤에 다시 시도해 주세요.",

  // ── 레이팅 대상곡 ───────────────────────────────────────────────────────
  "ratingTarget.empty": "레이팅 기록이 없습니다.",
  "ratingTarget.body": "**신곡 NEW ✦ {newCount}곡**\n{newBlock}\n**구곡 OTHERS ✦ {otherCount}곡**\n{otherBlock}",
  "ratingTarget.footer": "총 {total}곡  ✦  RS=곡별 레이팅 점수",

  // ── 프로필 버튼 ─────────────────────────────────────────────────────────
  "profileButton.recent": "최근 플레이",
  "profileButton.ratingTarget": "레이팅 대상곡",
  "profileButton.map": "지방 진행도",

  // ── /목표 ───────────────────────────────────────────────────────────────
  "goal.needCriteriaOrAchievement": "`기준` 선택지 또는 `달성률` 중 하나를 지정하세요.",
  "goal.needRating": "레이팅 목표에는 `레이팅` 값이 필요합니다.",
  "goal.needChartAndDiff": "채보 목표에는 `곡` 과 `난이도` 가 필요합니다.",
  "goal.needLevel": "집계 목표에는 `레벨` 이 필요합니다. (예: 13, 13+, 13-14+)",
  "goal.badLevelFormat": "`레벨` 형식이 올바르지 않습니다. 예: `13`, `13+`, `13-14+`",
  "goal.listTitle": "🎯 {name} 님의 목표",
  "goal.listFooter": "{done}/{total} 완료{page} ✦ 동기화할 때마다 자동 갱신",
  "goal.listFooterPage": " ✦ {index}/{pages}페이지",
  "goal.defaultName": "유저",
  "goal.limitReached": "목표는 최대 {max}개까지 등록할 수 있습니다. 먼저 `/목표` 의 삭제 버튼으로 정리해주세요.",
  "goal.progressValue": "`{bar}` {percent}% ✦ {value}{target}{done}",
  "goal.addButton.rating": "레이팅 목표 추가",
  "goal.addButton.chart": "채보 목표 추가",
  "goal.addButton.aggregate": "집계 목표 추가",
  "goal.deleteButton": "삭제",
  "goal.modalTitle.rating": "레이팅 목표 추가",
  "goal.modalTitle.chart": "채보 목표 추가",
  "goal.modalTitle.aggregate": "집계 목표 추가 (레벨 구간 N곡)",
  "goal.criterionByAchievement": "달성률로 정하기 (아래 칸에 입력)",
  "goal.criterionHelp": "달성률 칸을 채우면 기준 대신 그 값을 씁니다.",
  "goal.songNotFound": "`{title}` 곡을 찾지 못해 추가하지 않았습니다. 곡명이나 별명을 확인해 주세요.{suggest}",
  "goal.songSuggest": "\n-# 비슷한 곡: {titles}",
  "goal.added": "✅ 목표를 추가했습니다: **{label}**\n{progress}",
  "goal.empty": "{name} 님의 목표가 없습니다. 아래 **추가** 버튼으로 첫 목표를 세워 보세요.",
  "goal.field.diff": "난이도",
  "goal.field.kind": "타입",
  "goal.field.criterion": "기준",
  "goal.kindAny": "무관",
  "goal.inputRating": "목표 레이팅",
  "goal.inputTitle": "곡명",
  "goal.inputTitlePlaceholder": "곡명이나 별명",
  "goal.inputAchievement": "달성률 (기준 대신 쓸 때)",
  "goal.inputLevel": "레벨",
  "goal.inputCount": "곡 수 (비우면 구간 전곡)",
  "goal.inputCountPlaceholder": "예: 30",
  "goal.badNumber": "숫자를 확인해 주세요. 레이팅 1~20000, 달성률 0~101, 곡 수 1~2000.",
  "goal.deleteMenuTitle": "## 목표 삭제\n-# 지울 목표를 고르세요.",
  "goal.deleteEmpty": "등록된 목표가 없습니다.",
  "goal.deletePlaceholder": "지울 목표",
  "goal.deleteConfirm": "**{label}** 을(를) 삭제할까요?",
  "goal.deleteButtonConfirm": "삭제",
  "goal.deleted": "🗑️ 삭제했습니다: **{label}**",
  "goal.deleteMissing": "이미 지워진 목표입니다.",
  "goal.alreadyDone": "  ✅ 이미 달성된 목표입니다.",
  "goal.progressNeedsProfile": "`/마이시프트 연동`으로 maishift 계정을 연동하면 자동으로 갱신됩니다.",

  // ── /랜덤 ───────────────────────────────────────────────────────────────
  "random.rangeAllLabel": "전 상수",
  "random.rangeLabel": "상수 {range}",
  "random.baseSuffix": " (무인)",
  "random.menuTitle": "## 랜덤 조건\n-# 고른 뒤 아래 버튼을 누르면 채널에 곡이 올라갑니다.",
  "random.menuOption": "{field}: {value}",
  "random.field.min": "최소 상수",
  "random.field.max": "최대 상수",
  "random.field.kind": "타입",
  "random.field.diff": "난이도",
  "random.field.genre": "장르",
  "random.field.version": "버전",
  "random.field.play": "플레이여부",
  "random.field.count": "개수",
  "random.field.playlist": "플레이리스트",
  "random.valueAll": "전체",
  "random.valueNone": "없음",
  "random.valueCustom": "직접 입력",
  "random.valuePlaylistInput": "번호·주소 직접 입력",
  "random.versionToOld": "▸ 옛 버전 (maimai~FiNALE) 보기",
  "random.versionToDx": "▸ DX 버전 (でらっくす~) 보기",
  "random.playlistModalTitle": "플레이리스트",
  "random.playlistModalLabel": "maishift 플레이리스트 번호나 주소",
  "random.valuePlayed": "플레이",
  "random.valueUnplayed": "미플레이",
  "random.countValue": "{count}곡",
  "random.menuUserHeading": "-# 플레이여부를 볼 유저",
  "random.menuGo": "뽑기",
  "random.modalTitle": "상수 범위",
  "random.badConstant": "상수는 1.0~15.0 사이 숫자로 입력해 주세요.",
  "random.needProfileForPlayFilter": "플레이여부 필터는 maishift 연동이 필요합니다. `/마이시프트 연동`으로 연동해 주세요.",
  "random.noMatch": "조건에 맞는 곡이 없습니다.",
  "songCard.chart": "{diff} **{constant}**",
  "songCard.chartSuffix": "  ✦  {text}",
  "random.header": "## 랜덤",
  "random.headerFilters": "## 랜덤\n-# {filters}",
  "random.cardInfo": "-# {info}",
  "random.cardRecord": "{rank} **{achievement}** {marks}",
  "random.footer": "-# {text}",
  "random.playlistLabel": "플레이리스트 「{title}」",
  "random.playlistFooter": "{owner} 님의 플레이리스트 ✦ {count}보면",

  // ── /곡추천 ─────────────────────────────────────────────────────────────
  "songrec.noRecords": "기록이 없습니다. maishift에 기록을 올린 뒤 다시 시도해 주세요.",
  "songrec.noCandidates": "추천할 채보를 찾지 못했습니다.",
  "songrec.notPlayed": "미플레이",
  "songrec.newSong": "신곡",
  "songrec.oldSong": "구곡",
  "songrec.header": "## 곡 추천\n-# 레이팅 대상곡 기준으로 레이팅이 오르는 보면입니다.",
  "songrec.headerPeer": "## 곡 추천\n-# 같은 레이팅대({band})에서 자주 플레이하는 보면입니다.",
  "songrec.cardTarget": "목표 {rank} **{ach}%**",
  "songrec.cardRating": "레이팅 **+{delta}** ({from} → {to})",
  "songrec.cardSongRating": "{pool} ✦ 곡 점수 {from} → {to}",
  "songrec.cardPeer": "비슷한 실력의 플레이어 {share}%가 {rank}를 달성했습니다.",
  "songrec.footer": "-# {text}",
  "songrec.menuTitle": "## 곡 추천 조건\n-# 대상 {user} ✦ 고른 뒤 아래 버튼을 누르면 채널에 추천이 올라갑니다.",
  "songrec.menuOption": "{field}: {value}",
  "songrec.field.mode": "모드",
  "songrec.field.level": "레벨",
  "songrec.field.criterion": "기준",
  "songrec.field.category": "곡분류",
  "songrec.field.play": "플레이여부",
  "songrec.field.count": "개수",
  "songrec.valueAll": "전체",
  "songrec.modeRating": "레이팅 올리기",
  "songrec.modeNext": "레벨 다음 곡",
  "songrec.played": "플레이",
  "songrec.countValue": "{count}곡",
  "songrec.menuGo": "추천받기",
  "reroll.again": "다시 뽑기",
  "reroll.change": "조건 바꾸기",
  "reroll.loading": "뽑는 중…",
  "reroll.ownerOnly": "다시 뽑기는 결과를 받은 사람만 할 수 있습니다. 조건 바꾸기로 직접 뽑아 보세요.",
  "reroll.expired": "이 버튼은 더 쓸 수 없습니다. 명령어로 다시 실행해 주세요.",
  "songrec.nextHeader": "## 다음 {level} {criterion} 추천\n-# 현재 {total}개 중 {cleared}개 달성했습니다.",
  "songrec.cardNow": "현재 {current}",
  // 레벨 다음 곡 기준 PLAYED(maishift: 60% 이상 기록). 머리글·카드·기준 줄에는 앞의 것, 조건 창에는 뒤의 것.
  "songrec.criterionPlayed": "플레이",
  "songrec.criterionPlayedMenu": "플레이 (60% 이상)",
  "songrec.cardNextPeer": "비슷한 실력의 플레이어 {share}%가 {criterion}를 달성했습니다.",
  // {criterion} 은 S~SSS+·FC·AP 라 모두 받침 없이 읽혀 "를".
  "songrec.nextFooter": "{level} {criterion}를 {from}~{to}% 달성한 {players}명 기준입니다.",
  "songrec.nextAllCleared": "{level} 레벨은 모두 {criterion} 이상입니다.",
  "songrec.nextNoStats": "지금은 maishift 통계를 받을 수 없습니다. 잠시 뒤에 다시 시도해 주세요.",
  "songrec.nextSuppressed": "비슷한 실력의 플레이어가 적어 통계가 없습니다.",
  "songrec.nextNoCandidates": "조건에 맞는, 아직 달성하지 못한 보면이 없습니다.",

  // ── /플레이트 ───────────────────────────────────────────────────────────
  "plate.typeNeedsVersion": "`종류` 는 `버전` 을 함께 고를 때만 씁니다.",
  "plate.noCatalog": "곡 목록을 아직 받지 못했습니다. 잠시 뒤에 다시 시도해 주세요.",
  "plate.unknownVersion": "`{version}` 플레이트를 찾지 못했습니다. 목록에서 골라 주세요.",
  "plate.failed": "플레이트 이미지를 만들지 못했습니다. 잠시 뒤에 다시 시도해 주세요.",
  "plate.selectPlaceholder": "다른 플레이트 보기",
  "plate.showOld": "▸ 옛 버전 플레이트 (真~舞) 보기",
  "plate.showDx": "▸ DX 버전 플레이트 (熊~) 보기",
  "plate.overviewButton": "전체 보기",

  // ── /플레이리스트 ───────────────────────────────────────────────────────
  "playlist.badId": "목록에서 플레이리스트를 고르거나, 번호나 maishift 플레이리스트 주소를 입력해 주세요. 목록에는 캐롤봇에서 한 번이라도 연 공개 플레이리스트가 나옵니다.",
  "playlist.choice": "{title} — {owner} · {count}보면 (#{id})",
  "playlist.choiceNew": "#{id} 플레이리스트 불러오기",
  "playlist.notFound": "플레이리스트를 찾지 못했습니다. 번호를 확인하고, 공개된 플레이리스트인지 확인해 주세요.",
  "playlist.unavailable": "지금은 maishift 플레이리스트를 받을 수 없습니다. 잠시 뒤에 다시 시도해 주세요.",
  "playlist.empty": "보면이 없는 플레이리스트입니다.",
  "playlist.failed": "플레이리스트 이미지를 만들지 못했습니다. 잠시 뒤에 다시 시도해 주세요.",

  // ── 공통 (외부 링크) ────────────────────────────────────────────────────
  "common.externalLink": "[▶ 외부출력]({url})",

  // ── /문의 ───────────────────────────────────────────────────────────────
  "report.modalTitle": "문의 작성",
  "report.contentLabel": "제보 내용",
  "report.attachmentLabel": "사진·영상 첨부 (선택)",
  "report.noTitle": "(제목 없음)",
  "report.noSummary": "(요약 없음)",
  "report.previewFooter": "아래에서 생성하면 Github team-carol/carol 레포지토리에 이슈가 등록됩니다.",
  "report.tooShortNotice": "제보 내용이 짧아 근거 없는 세부는 생성하지 않았습니다. 취소 후 재현 방법·기대 동작을 더 자세히 적어주시면 더 정확한 이슈가 만들어집니다.",
  "report.createButton": "이슈 생성",
  "report.cancelButton": "취소",
  "report.notConfigured": "제보 기능이 설정되지 않았습니다. 관리자에게 문의해주세요.",
  "report.noChannel": "채널 정보를 확인할 수 없습니다. 서버 채널에서 다시 시도해주세요.",
  "report.expired": "요청이 만료되었습니다. 다시 시도해주세요.",
  "report.expiredRetry": "요청이 만료되었습니다. `/문의` 로 다시 시도해주세요.",
  "report.failed": "오류가 발생했습니다. 잠시 후 다시 시도해주세요.",

  // ── 버튼 상호작용 ───────────────────────────────────────────────────────
  "button.needProfile": "먼저 `/마이시프트 연동`으로 maishift 계정을 연동해 주세요.",
  "button.profileNotFound": "프로필을 찾을 수 없습니다.",
  "button.songNotFound": "곡을 찾을 수 없습니다.",
  "button.recentStale": "최근 플레이 목록은 캐롤봇 추가 북마클릿을 실행할 때 받아 옵니다. 마지막 실행 뒤에 maishift만 갱신되어 지금 목록은 예전 것이라 보여 드리지 않습니다. maimai DX NET에서 추가 북마클릿을 다시 실행하면 보입니다.",
  "button.mapNotFound": "지방 진행도를 찾을 수 없습니다.",
  "button.shareFooter": "{name}의 플레이  ✦  공유: {sharer}",
  "button.mapShareFooter": "{name}의 지방 진행도  ✦  공유: {sharer}",
  "button.ownMapOpenOnly": "본인 지방 진행도만 열 수 있습니다.",
  "button.ownMapViewOnly": "본인 지방 진행도만 볼 수 있습니다.",
  "button.ownMapShareOnly": "본인 지방 진행도만 공유할 수 있습니다.",

  // ── 문의 API 오류 ───────────────────────────────────────────────────────
  "issue.timeout": "요청 시간 초과",
  "issue.networkError": "네트워크 오류",
  "issue.badInput": "⚠️ 입력을 확인해주세요. 제보 내용이 비어있거나 형식이 올바르지 않습니다.",
  "issue.draftFailed": "⏳ AI 초안 생성이 일시적으로 실패했습니다. 잠시 후 다시 시도해주세요.",
  "issue.unreachable": "⏳ 제보 서버에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.",
  "issue.serverError": "❌ 제보 처리 중 서버 오류가 발생했습니다. 관리자에게 문의해주세요.",
  "issue.unknownError": "❌ 알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",

  // ── /상태 (표기 단위) ───────────────────────────────────────────────────
  "status.days": "{value}일",
  "status.hours": "{value}시간",
  "status.minutes": "{value}분",
  "status.pingMeasuring": "측정 중",
  "status.none": "없음",
  // 봇 프로필의 상태 메시지. 30분마다, 서버에 들어가거나 나갈 때, /관리에서 문구를 바꿀 때 다시 적용한다.
  "status.presence": "v{version} ✦ /마이시프트 연동",

  // ── 목표 문구 ───────────────────────────────────────────────────────────
  "goalText.orAbove": "{value} 이상",
  "goalText.percentOrAbove": "{value}% 이상",
  "goalText.ratingTarget": "레이팅 {target} 도달",
  "goalText.scopeAll": "전곡",
  "goalText.scopeCount": "{count}개",
  "goalText.noRecord": "미기록",
  "goalText.songCount": "{count}곡",
  "goalText.poolSize": "구간 내 채보 {count}개",
  "goalText.noConstantData": "곡 상수 데이터 없음",

  // ── 개인정보처리방침 고지 ───────────────────────────────────────────────
  "policy.updatedTitle": "**캐롤봇 개인정보처리방침과 이용약관이 바뀌었습니다** ({date})",
  "policy.updatedBody":
    "이제 플레이 기록은 maishift에서 받고, 캐롤봇 추가 북마클릿은 maishift에 없는 정보(친구 코드, 최근 플레이, 지방, 게임 설정, 서클)만 보냅니다. " +
    "`/마이시프트 해제`를 하면 maishift 정보로 만든 성과와 목표 진행률을 지웁니다. 자세한 내용은 아래 방침을 확인해 주세요.",

  // ── 이미지 카드 (/프로필, /서클, /성과, /레이팅표) ─────────────────────────
  // 카드 그림 안의 글. 바꾸면 캐시된 카드도 다음 요청 때 새 문구로 다시 그린다(cardTextSignature).
  // 게임 용어(난이도, 랭크, FC/AP, ST/DX)와 숫자는 카드 코드에 그대로 둔다.
  "card.createdBy": "Created by",
  "card.lastSynced": "마지막 동기화 {time} (KST)",
  // 레이팅 플레이트 아래 다음 단계 진행 바(프로필 카드)
  "card.plateNext": "{tier}까지 {left}",
  // 레이팅 단계 이름(게임 플레이트 색). 금부터는 뒤에 I~IV 가 붙는다.
  "card.plate.white": "하양",
  "card.plate.blue": "파랑",
  "card.plate.green": "초록",
  "card.plate.yellow": "노랑",
  "card.plate.red": "빨강",
  "card.plate.purple": "보라",
  "card.plate.bronze": "동",
  "card.plate.silver": "은",
  "card.plate.gold": "금",
  "card.plate.platinum": "백금",
  "card.plate.rainbow": "무지개",
  "card.plate.hyperRainbow": "무지개(극)",

  "profileCard.eyebrow": "PLAYER PROFILE ✦ {server}",
  "profileCard.circleChip": "CIRCLE",
  "profileCard.newSum": "신곡 {count}곡 합계",
  "profileCard.oldSum": "구곡 {count}곡 합계",
  "profileCard.average": "평균 {value}",
  "profileCard.playCount": "현재 버전 플레이",
  "profileCard.totalPlayCount": "누적 플레이",
  "profileCard.clearTitle": "클리어 현황",
  "profileCard.clearMeta": "{count}개 채보 플레이",
  "profileCard.rankOther": "그 외",
  "profileCard.ratingTitle": "히스토리",
  "profileCard.ratingEmpty": "동기화 기록이 쌓이면 히스토리가 표시됩니다.",
  "profileCard.ratingLegend": "추정 (성과 기록으로 계산)",
  "profileCard.playsTitle": "플레이 횟수",
  "profileCard.playsMeta": "누적 {total}회 ✦ 현재 버전 {current}회",
  "history.empty": "아직 maishift 히스토리가 없습니다.",
  "history.pastPrivateSelf": "maishift에서 이전 기록 공개 설정이 꺼져 있어 히스토리를 볼 수 없습니다.",
  "history.pastPrivate": "{user} 님은 maishift에서 이전 기록을 공개하지 않았습니다.",
  "history.failed": "히스토리 이미지를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.",
  "history.period.all": "전체",
  "history.period.version": "현재 버전",
  "history.period.365": "최근 1년",
  "history.period.182": "최근 6개월",
  "history.period.91": "최근 3개월",
  "history.period.30": "최근 1개월",
  "history.period.14": "최근 2주",
  "history.period.7": "최근 1주",
  "historyCard.eyebrow": "HISTORY ✦ {server}",
  "historyCard.versionWeek": "{version} {week}주차",
  "historyCard.range": "{from} ~ {to} ✦ {days}일간",
  "historyCard.playCount": "플레이 카운트",
  "historyCard.course": "단위",
  "historyCard.class": "CLASS",
  "historyCard.stars": "투어 멤버",
  "historyCard.ratingTitle": "레이팅",
  "historyCard.playsTitle": "플레이 횟수",
  "historyCard.gapDays": "+{days}일",
  "stampCard.eyebrow": "STAMP CARD ✦ {server}",
  "stampCard.summary": "{count}장 ✦ 완료 {complete}장",
  "stampCard.partner": "파트너",
  "stampCard.songs": "곡",
  "stampCard.others": "기타",
  "stampCard.complete": "COMPLETE",
  "stampCard.completeMeta": "{count}장",
  "stampCard.remaining": "완료까지 {days}일 출석 남음 ({duo}{daysDuo}일)",
  "stampCard.songsRemaining": "전체 완료까지 {total}일, 새 채보 완료까지 {latest}일 출석 남음 ({duo}{totalDuo}일, {latestDuo}일)",
  "stampCard.newChart": "새 채보",
  "plateCard.eyebrow": "VERSION PLATES ✦ {server}",
  "plateCard.summary": "플레이트 {held}개 획득 ✦ {plates}개 버전",
  "plateCard.versionColumn": "버전",
  "plateCard.overviewTitle": "버전 플레이트",
  "plateCard.overviewMeta": "조건을 넘은 보면 / 대상 보면",
  "plateCard.overviewNote": "極 FC ✦ 将 SSS ✦ 神 AP ✦ 舞舞 FDX ✦ 覇者 CLEAR 이상",
  "plateCard.complete": "완료",
  "plateCard.detailEyebrow": "VERSION PLATE ✦ {server}",
  "plateCard.detailSummary": "{prefix} ✦ {versions} ✦ 대상 {total}보면",
  "plateCard.platesTitle": "플레이트",
  "plateCard.imageCredit": "플레이트 그림: LXNS",
  "plateCard.tileDone": "획득",
  "plateCard.tileLeft": "{left}보면 남음",
  "plateCard.tileLeftDifficulty": "{left}보면 남음 ✦ 난이도 {value}",
  "plateCard.tileLeftUnreachable": "{left}보면 남음 ✦ 같은 레이팅대 달성자 없음",
  "plateCard.difficultyNote": "난이도: 레이팅 {band} 플레이어 기록 기준 maishift 지표 (대략 0~10, 1 오르면 약 2배)",
  "plateCard.remainingTitle": "남은 보면 ✦ {type} {label}",
  "plateCard.remainingMeta": "{count}보면 ✦ 가까운 순",
  "plateCard.allDone": "모든 보면을 달성했습니다.",
  "plateCard.notPlayed": "미플레이",
  "plateCard.more": "외 {count}보면은 생략했습니다.",
  "plateCard.firstRating": "이 플레이트를 처음 얻은 사람들은 그날 최고 레이팅 이론값보다 중앙값 {gap}점 낮았습니다. 지금 {name} 님은 {mine}점 낮습니다.",
  "plateCard.totalMismatch": "maishift 는 대상을 {total}보면으로 셉니다. 대상에서 빠지는 곡 정보가 달라 차이가 날 수 있습니다.",
  "playlistCard.eyebrow": "PLAYLIST ✦ {server}",
  "playlistCard.summary": "{owner} 님의 플레이리스트",
  "playlistCard.meta": "{count}보면 ✦ {updated} 수정",
  "playlistCard.played": "플레이",
  "playlistCard.sss": "SSS 이상",
  "playlistCard.sssPlus": "SSS+ 이상",
  "playlistCard.fc": "FC 이상",
  "playlistCard.ap": "AP 이상",
  "playlistCard.notPlayed": "미플레이",
  "playlistCard.more": "외 {count}보면은 생략했습니다.",
  "playlistCard.source": "maishift 공개 플레이리스트",
  "trackCard.versionPosition": "{order}/{total}",
  "trackCard.player": "{name} 님의 기록",
  "trackCard.myRecord": "기록",
  "trackCard.noRecord": "아직 플레이 기록이 없습니다.",
  "trackCard.achievement": "달성률",
  "trackCard.dxScore": "디럭스코어",
  "trackCard.rating": "레이팅",
  "trackCard.sRating": "S-레이팅 {value}",
  "trackCard.rank": "랭크",
  "trackCard.scoreHistory": "달성률 변화",
  "trackCard.scoreHistoryMeta": "{count}번의 기록 경신",
  "trackCard.scoresHidden": "maishift에서 이전 기록을 공개하지 않았습니다.",
  "trackCard.scoresEmpty": "아직 점수 기록이 없습니다.",
  "trackCard.firstRecord": "초견",
  "trackCard.theory": "이론치",
  "trackCard.levelHistory": "버전별 상수",
  "trackCard.levelsEmpty": "상수 기록이 없습니다.",
  "trackCard.distribution": "레이팅 구간별 달성률 분포",
  "trackCard.distributionMeta": "maishift 사용자 기준 ✦ {date} 집계",
  "trackCard.distEmpty": "분포 정보가 없습니다.",
  "trackCard.people": "{count}명",
  "historyChart.month": "{month}월",
  "historyChart.year": "{year}",
  "profileCard.playsTotal": "누적",
  "profileCard.playsCurrent": "현재 버전",
  "profileCard.recentTitle": "최근 플레이",
  "profileCard.recentMeta": "최근 {count}곡",
  "profileCard.recentEmpty": "최근 플레이 기록이 없습니다.",
  "profileCard.friendCode": "친구 코드 {code}",
  "profileCard.topPercent": "레이팅 상위",
  "profileCard.topPercentSub": "최근 {days}일 maishift {players}명 중",

  "circleCard.eyebrow": "CIRCLE ✦ {server}",
  "circleCard.code": "{code}",
  "circleCard.monthPoints": "{month}월 서클 포인트",
  "circleCard.resetDays": "초기화까지 D-{days}",
  "circleCard.resetToday": "초기화까지 D-DAY",
  "circleCard.rank": "포인트 순위",
  "circleCard.rankValue": "{rank}위",
  "circleCard.rankUpdated": "{time} 갱신",
  "circleCard.nextReward": "다음 보상까지 PT",
  "circleCard.members": "멤버",
  "circleCard.challengeTitle": "서클 챌린지",
  "circleCard.challengeMeta": "이번 주 과제곡",
  "circleCard.achievement": "서클 달성률",
  "circleCard.nextWeek": "NEXT WEEK",
  "circleCard.forecastNote": "다음 주 예고",
  "circleCard.forecastUnknown": "알 수 없는 곡",
  "circleCard.progressTitle": "이번 달 진행도",
  "circleCard.progressMeta": "포인트 기간 {period}",
  "circleCard.progressStage": "현재 단계",
  "circleCard.progressMyPoints": "내 서클 포인트",
  "circleCard.progressTotal": "서클 합계 포인트",
  "circleCard.ruleRainbow": "상위 10위",
  "circleCard.ruleGold": "상위 20%",
  "circleCard.ruleSilver": "상위 40%",
  "circleCard.ruleBronze": "상위 70%",
  "circleCard.ruleMinPoints": "10,000 PT+",
  "circleCard.rulePurple": "10,000 PT",
  "circleCard.ruleRed": "7,000 PT",
  "circleCard.ruleYellow": "4,000 PT",
  "circleCard.ruleGreen": "2,000 PT",
  "circleCard.ruleWhite": "2,000 PT 미만",
  "circleCard.nextTitle": "다음 단계까지",
  "circleCard.nextPoints": "{stage}까지 {points} PT",
  "circleCard.nextProgress": "{current} / {target} PT",
  "circleCard.nextRank": "{stage}: {rule}",
  "circleCard.nextRankNow": "현재 {rank}위 · {points} PT",
  "circleCard.topStage": "최고 단계",
  "circleCard.membersTitle": "멤버 포인트",
  "circleCard.membersMeta": "{month}월 | 포인트 순",
  "circleCard.membersEmpty": "멤버 목록을 가져오지 못했습니다.",
  "circleCard.leader": "LEADER",
  "circleCard.memberPoints": "{points} PT",
  "circleCard.memberRating": "{rating}",
  // 서클 정보는 서클원 누구든 동기화한 것이라(서클 공유) 동기화한 사람이 아니라 카드 주인을 쓴다.
  "circleCard.owner": "{player} 님의 서클",

  "achievementCard.eyebrow": "DAILY ACHIEVEMENTS",
  "achievementCard.title": "오늘의 성과",
  "achievementCard.subtitle": "{day} ✦ 한국시간 오전 4시 기준",
  "achievementCard.page": "{page}/{total}페이지",
  "achievementCard.count": "COUNT",
  "achievementCard.ratingGain": "RATING GAIN",
  "achievementCard.emptyTitle": "오늘의 의미 있는 성과가 없습니다",
  "achievementCard.emptyBody": "한국시간 오전 4시부터 다음 오전 4시까지의 성과입니다",
  "achievementCard.ratingUp": "rating +{value}",
  "achievementCard.rating": "rating {value}",
  "achievementCard.ratingUnknown": "rating —",
  // 그날 /운세 내 구간의 곡에서 낸 성과에 붙는 표시
  "achievementCard.fortune": "행운의 곡",

  "ratingCard.sectionNew": "NEW",
  "ratingCard.sectionOthers": "OTHERS",
  "ratingCard.sectionBest": "BEST",
  "ratingCard.sectionVolforce": "VOLFORCE",
  "ratingCard.sectionSRating": "S-RATING",
  "ratingCard.top": "TOP {count}",
  "ratingCard.avg": "avg",
  "ratingCard.ratingLabel": "RATING",
  "ratingCard.volforceLabel": "VOLFORCE",
  "ratingCard.potentialLabel": "POTENTIAL",
  "ratingCard.sRatingLabel": "S-RATING",
  "ratingCard.futureBadge": "{version} 미래시",

  // ── 패치노트 (관리 페이지에서 게시 → 다음 명령 때 1회) ────────────────────
  "patchNotes.defaultTitle": "📢 캐롤봇 {version} 업데이트",
  "patchNotes.defaultTitleNoVersion": "📢 캐롤봇 업데이트",
  "patchNotes.footer": "이 안내는 한 번만 표시됩니다.",

  // ── /관리 (별명·문구 관리) ───────────────────────────────────────────────
  "admin.embedTitle": "🛠 캐롤봇 관리",
  "admin.embedBody":
    "아래 버튼으로 관리 페이지를 엽니다.\n" +
    "곡 별명 · 봇 출력 문구 · 채보 등록 · 패치노트를 관리할 수 있습니다.\n\n" +
    "⏳ 링크는 **60분** 후 만료됩니다. (본인만 사용하세요)",
  "admin.buttonLabel": "관리 페이지 열기",
} as const;

export type MessageKey = keyof typeof MESSAGES;

export const MESSAGE_KEYS = Object.keys(MESSAGES) as MessageKey[];

// 기본값에서 {name} 자리표시자를 뽑는다. 오버라이드 검증의 허용 목록이 된다.
const PLACEHOLDER = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

export function placeholdersOf(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), (m) => m[1]))];
}

export function defaultOf(key: MessageKey): string {
  return MESSAGES[key];
}

// 오버라이드 캐시. DB에서 loadMessages()로 채운다.
let overrides = new Map<string, string>();

export function applyMessageOverrides(rows: { key: string; text: string }[]): void {
  overrides = new Map(rows.filter((r) => (MESSAGES as Record<string, string>)[r.key] !== undefined).map((r) => [r.key, r.text]));
  cardSignature = null;
}

// 이미지 카드 문구의 서명. 카드 캐시 키(메모리)와 레이팅표 DB 캐시 버전에 섞어, 문구를 바꾸면 다시 그리게 한다.
const CARD_KEY_PREFIXES = ["card.", "profileCard.", "circleCard.", "circleColor.", "achievementCard.", "ratingCard.", "trackCard.", "stampCard.", "plateCard.", "playlistCard."];
let cardSignature: number | null = null;

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 카드 문구(기본값+오버라이드)의 32비트 해시. 오버라이드가 바뀔 때만 다시 계산한다. */
export function cardTextSignature(): number {
  if (cardSignature === null) {
    const text = MESSAGE_KEYS.filter((k) => CARD_KEY_PREFIXES.some((p) => k.startsWith(p))).map((k) => `${k}=${rawText(k)}`).join("\n");
    cardSignature = fnv1a(text);
  }
  return cardSignature;
}

/** DB 캐시처럼 정수 버전 한 칸만 있는 곳용: 카드 버전과 문구 서명을 합친 양의 int32. */
export function cardCacheVersion(base: number): number {
  return fnv1a(`${base}|${cardTextSignature()}`) & 0x7fffffff;
}

export function getOverride(key: MessageKey): string | null {
  return overrides.get(key) ?? null;
}

export function rawText(key: MessageKey): string {
  return overrides.get(key) ?? MESSAGES[key];
}

/** 문구를 가져와 {name} 자리표시자를 치환한다. 값이 없는 자리표시자는 그대로 둔다. */
export function msg(key: MessageKey, vars?: Record<string, string | number>): string {
  const text = rawText(key);
  if (!vars) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/** 오버라이드 유효성 검사. 문제가 없으면 null, 있으면 사유 문자열. */
export function validateOverride(key: MessageKey, text: string): string | null {
  if (typeof text !== "string") return "문자열이 아닙니다";
  if (!text.trim()) return "빈 문구는 저장할 수 없습니다";
  // Discord 임베드 설명 상한(4096)을 넘지 않게 막는다.
  if (text.length > 4000) return `너무 깁니다 (${text.length}자 / 최대 4000자)`;
  const allowed = new Set(placeholdersOf(MESSAGES[key]));
  const used = placeholdersOf(text);
  const unknown = used.filter((v) => !allowed.has(v));
  if (unknown.length) {
    return `기본값에 없는 자리표시자입니다: ${unknown.map((v) => `{${v}}`).join(", ")}`;
  }
  const missing = [...allowed].filter((v) => !used.includes(v));
  if (missing.length) {
    return `빠진 자리표시자가 있습니다: ${missing.map((v) => `{${v}}`).join(", ")}`;
  }
  return null;
}

// DB의 오버라이드를 읽어 캐시에 반영한다. 기동 시와 문구 수정 직후에 호출한다.
// 문구를 다시 읽은 뒤 바로 다시 그려야 하는 곳(봇 상태 메시지 등)이 등록한다.
const reloadListeners: (() => void)[] = [];
export function onMessagesReloaded(fn: () => void): void { reloadListeners.push(fn); }

export async function loadMessages(): Promise<void> {
  const { getMessageOverrides } = await import("./storage");
  const rows = await getMessageOverrides();
  applyMessageOverrides(rows);
  console.log(`[messages] 문구 ${MESSAGE_KEYS.length}개 중 오버라이드 ${overrides.size}개 로드`);
  for (const fn of reloadListeners) {
    try { fn(); } catch (e) { console.error("[messages] 다시 읽은 뒤 처리 실패:", e); }
  }
}
