// mai-notes.com 이 공개하는 manifest.json 의 형태.
//
// 이 파일에는 **메타데이터만** 들어 있다(곡 정보, 난이도, 정수, 노트 수).
// simai 본문은 없고, 채보 데이터가 존재하는지 여부만 has_chart_data 로 알려준다.
// 실제 채보를 받아오는 경로는 운영자 허락을 받은 뒤에 붙인다.

/** manifest.json 의 songs 값. 키는 곡 UUID. */
export interface ManifestSong {
  id: string;
  title: string;
  artist: string;
  bpm: string;
  genre: string;
  version: string;
  /** "deluxe" | "standard" — DX 보면인지 스탠다드인지. */
  type: string;
  release_date: string | null;
}

/** manifest.json 의 charts 배열 원소. */
export interface ManifestChart {
  id: string;
  song_id: string;
  /** "BASIC" | "ADVANCED" | "EXPERT" | "MASTER" | "Re:MASTER" */
  difficulty: string;
  level: string;
  internal_level: number | null;
  notes_designer: string | null;
  has_chart_data: boolean;
  notes: number | null;
  /** 붙은 태그 번호(Manifest.tags 의 id). 사용자들이 요청해 붙인 것이라 없는 보면이 많다. */
  tags?: number[];
}

/** manifest.json 의 tags 배열 원소. 이름은 일본어(縦連・トリル 등), tag_group 은 묶음(おすすめ・傾向・タップ・スライド基礎…). */
export interface ManifestTag {
  id: number;
  name: string;
  tag_group: string;
  sort_index: number;
}

export interface Manifest {
  generated_at: string;
  songs_count: number;
  charts_count: number;
  songs: Record<string, ManifestSong>;
  charts: ManifestChart[];
  tags?: ManifestTag[];
}

/**
 * 캐롤봇이 manifest 에서 꺼내 저장하는 항목의 판. 올리면 다음 동기화 한 번은 ETag 없이 받아(304 로 끝나지 않게)
 * 새로 꺼내는 항목을 채운다(24시간 하한은 그대로). 1 = 태그(2026-12).
 */
export const MANIFEST_FORMAT = 1;

/** 난이도 이름 → 캐롤봇 내부 번호. src/bot/commands/chart.ts 의 DIFF_LABEL 과 같은 값. */
export const DIFFICULTY_NUMBER: Record<string, number> = {
  "BASIC": 1, "ADVANCED": 2, "EXPERT": 3, "MASTER": 4, "Re:MASTER": 5,
};
