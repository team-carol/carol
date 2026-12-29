export const MAIMAI_SERVERS = ["intl", "jp"] as const;
export type MaimaiServer = (typeof MAIMAI_SERVERS)[number];
export function isMaimaiServer(value: string): value is MaimaiServer { return value === "intl" || value === "jp"; }
export interface CachedProfile { profileKey:string; server:MaimaiServer; friendCode:string; playerName:string; rating:number; ratingMax:number; trophy:string; trophyClass:string; avatar:string; gradeImg:string; courseImg:string; circleJson?:string; stars:string; comment:string; playCount:number; totalPlayCount:number; lastSyncedAt:number; /** 캐롤봇 추가 북마클릿으로 서클·최근 플레이·지방을 동기화한 시각. maishift 연동이면 lastSyncedAt 은 maishift 업로드 시각이라 따로 둔다. 실행한 적이 없으면 없다. */ extrasSyncedAt?:number; /** circleJson 을 동기화한 시각. 서클 공유로 다른 서클원이 더 최근에 동기화했으면 그 시각. */ circleSyncedAt?:number; recentJson:string; topJson:string; clearJson:string; mapJson:string; /** "maishift" 면 프로필·기록이 maishift 에서 온 값(출처 표기용). */ source?:"maishift"; /** maishift 업로드마다의 레이팅·누적 플레이 횟수(시간순). maishift 연동일 때만. */ maishiftHistory?:MaishiftHistoryPoint[]; /** 그 지역의 버전 목록(출시 시각 포함). maishift 연동일 때만. */ maishiftVersions?:MaishiftVersion[]; /** maishift 가 공개하는 친구 코드(사용자가 maishift 에서 친구 코드를 공개했을 때만). */ maishiftFriendCode?:string; /** maishift "이전 기록 공개" 설정. 성과(기록 변화)를 다른 사람에게 보일지 정한다. */ maishiftPastPublic?:boolean; }
export interface MaishiftVersion { id:number; name:string; releasedAt:number; }
export interface MaishiftHistoryPoint { at:number; rating:number; playTotal:number; playCurrent:number; /** maishift 세대 번호(25=CiRCLE, 26=CiRCLE PLUS …) */ versionId:number; }
export interface OptionPresetInput { name:string; server:MaimaiServer; values:Record<string,string>; labels:Record<string,[string,string]>; }
export interface OptionPresetRow extends OptionPresetInput { id:number; updatedAt:number; }
/** scraper.UserOptionField 와 같은 모양(storage 는 scraper 를 import 하지 않는다). */
export interface UserOptionField { name:string; label:string; desc:string; value:string; options:[string,string][]; }
export interface PatchNoteInput { version:string; title:string; body:string; }
/** publishedAt=0 이면 초안. seen: 공개 후 이 노트를 본 등록 사용자 수(목록 조회 때만 채운다). */
export interface PatchNoteRow extends PatchNoteInput { id:number; publishedAt:number; createdAt:number; updatedAt:number; seen:number; }
export interface OptionSnapshot { server:MaimaiServer; fields:UserOptionField[]; syncedAt:number; }
export interface SongAliasRow { id:number; title:string; alias:string; isTranslation:boolean; }
export interface ArtistAliasRow { id:number; artist:string; alias:string; isTranslation:boolean; }
export interface BotMessageRow { key:string; text:string; }
export interface NameTranslationRow { kind:string; source:string; ko:string; imageUrl:string; }
/** /운세 운세 문장 묶음(src/fortuneTexts.ts). lines 는 문장 목록 JSON 배열. */
export interface FortuneTextRow { kind:string; lines:string; }
/** 서버 입장 인사(src/bot/welcome.ts). 빈 문자열 = 모름·없음. */
export interface GuildWelcomeRow { guildId:string; welcomedAt:number; channelId:string; messageId:string; }
export interface FortuneCommentRow { title:string; kind:string; diff:string; body:string; updatedAt:number; }
/** /운세 행운의 곡 성과(사람·날마다 하나). before/after 는 달성률(%), fc 는 새로 얻은 FC/AP 마크. */
export interface FortuneClearRow { discordUserId:string; day:string; tier:string; title:string; kind:string; diff:string; before:number; after:number; fc:string; achievedAt:number; }
export interface AchievementPlayEventInput { profileKey:string; discordUserId?:string; playDay:string; chartKey:string; detailIdx?:string; sourceSequence:number; playedAt:number; firstCapturedAt?:number; sourceKind?:string; legacyUpdatedAt?:number; recordJson:string; achievementVal:number; isNewScore?:boolean; ratingUp?:number|null; title?:string; diff?:string; level?:string; musicKind?:string; achievementText?:string; fc?:string; sync?:string; }
export interface AchievementPlayEventLogInput { profileKey:string; sourcePlayId?:string; playedAt:number; chartKey:string; sourceSequence:number; capturedAt?:number; recordJson:string; achievementVal:number; achievementBefore:number; fc:string; sync:string; ratingUp?:number|null; title:string; diff:string; level:string; musicKind:string; achievementText:string; levelConstant?:number|null; /** 성과를 만든 출처. maishift 기록 비교로 만든 성과는 "maishift"(연동 해제 때 지운다). 없으면 "clear_diff". */ sourceKind?:string; }
export interface AchievementPlayEventLogRecord extends AchievementPlayEventLogInput { eventKey:string; payloadHash:string; scoreGain?:number; isMeaningful?:boolean; levelConstant?:number|null; ratingGain?:number; }
export interface DailyAchievementSummary extends AchievementPlayEventLogRecord { achievementGain: number; achievementAfter:number; ratingGain:number; levelConstant?:number|null; }
/** maishift 업로드 하나에서 적어 둔 값. playTotal: 누적 플레이 횟수(프로필에 없었으면 null). */
export interface MaishiftUploadNote { at:number; rating:number; playTotal:number|null; }
export interface ChartClearInput { chartKey:string; achievementVal:number; fc:string; sync:string; }
// fcImproved/syncImproved: 이번 동기화에서 콤보/싱크 등급이 실제로 올라갔는지.
// 성과 이벤트에 "이미 갖고 있던" 마크(예: 달성률만 오른 날의 예전 FS)를 붙이지 않기 위함.
export interface ChartClearDiff extends ChartClearInput { achievementBefore:number; /** 직전 FC/AP 표시(레이팅 상승분의 AP 보너스 판단용) */ fcBefore:string; fcImproved:boolean; syncImproved:boolean; }
export interface GoalRow { id:number; discordUserId:string; kind:string; specJson:string; label:string; progress:number; currentJson:string; completedAt:number; createdAt:number; updatedAt:number; }
export interface GoalProgressUpdate { id:number; progress:number; currentJson:string; completedAt:number; }
