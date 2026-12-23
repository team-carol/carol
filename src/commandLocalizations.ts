/**
 * 슬래시 명령어 현지화(영어·일본어). 디스코드 클라이언트 언어가 영어(en-US·en-GB)나 일본어(ja)인 사용자에게
 * 명령어 이름·설명, 옵션(하위 명령) 이름·설명, 선택지 이름을 그 언어로 보여 준다. 기본값(한국어)은 코드의 SlashCommandBuilder 그대로다.
 *
 * - 디스코드는 현지화된 이름으로 실행해도 상호작용에는 기본 이름(명령·하위 명령·옵션)을 보낸다. 선택지 값은 현지화되지 않는다.
 *   그래서 라우팅(`findCommand`)·옵션 이름 복원(`restoreOptionNames`)은 현지화와 상관없이 기본 이름만 본다.
 * - /관리 → 명령어 덮어쓰기(src/commandOverrides.ts)는 한국어 기본값만 바꾸고, 이 표의 번역은 코드 값 그대로 올라간다
 *   (관리 페이지에서 한국어 설명을 고쳐도 영어·일본어 설명은 이 표를 고쳐야 바뀐다).
 * - 새 명령·옵션·선택지를 넣으면 여기에도 번역을 넣는다. 빠지면 test/unit/commandLocalizations.test.js 가 실패한다
 *   (빠진 채로 올려도 그 항목만 한국어로 보일 뿐 등록은 된다).
 * - 이름 규칙: 1~32자, 공백 없이 글자·숫자·-·_, 영문은 소문자(일본어는 가운뎃점 ・ 같은 문장 부호를 못 쓴다). 설명·선택지 이름은 1~100자.
 *   같은 명령 안에서 현지화한 옵션 이름은 다른 옵션의 기본 이름·같은 언어의 다른 옵션 이름과 겹치면 안 된다(디스코드 규칙).
 * - 용어는 플레이어들이 실제로 쓰는 말을 따른다(2026-12-10 조사: RemyWiki, Gamerch, 영어권 봇 안내 등).
 *   영어(국제판): Area(ちほー), B50(레이팅 대상곡 50곡), chart constant·internal level(보면 상수), Achievement(달성률), plate, STANDARD/DX, song rating.
 *   일본어(내수판): レーティング(이름)·レート(단곡 単曲レート), レーティング対象曲, 譜面定数·定数, 達成率, ちほー, 制覇系プレート(極·将·神·舞舞),
 *   スタンダード/でらっくす(譜面 종류), オプション(게임 옵션), 推移(시간에 따른 그래프). 'ベスト50'·'称号'·'推し曲' 은 쓰지 않는다.
 */
import type { CommandJson, OptionJson } from "./commandOverrides";

/** [영어, 일본어] */
type L10n = readonly [en: string, ja: string];
interface OptionL10n {
  name: L10n;
  description: L10n;
  /** 선택지 값(문자열로) → 이름 */
  choices?: Record<string, L10n>;
  /** 하위 명령의 옵션 */
  options?: Record<string, OptionL10n>;
}
interface CommandL10n {
  name: L10n;
  description: L10n;
  /** 코드의 옵션(하위 명령) 이름 → 번역 */
  options?: Record<string, OptionL10n>;
}

/** 영어는 미국·영국 둘 다 같은 값(한쪽만 넣으면 다른 쪽이 그 값을 빌려 쓰지만, 둘 다 넣어 둔다). */
export const LOCALES = ["en-US", "en-GB", "ja"] as const;
export type LocaleMap = Record<(typeof LOCALES)[number], string>;
const loc = ([en, ja]: L10n): LocaleMap => ({ "en-US": en, "en-GB": en, ja });

const USER: OptionL10n = {
  name: ["user", "ユーザー"],
  description: ["User to look up", "表示するユーザー"],
};
const FORMAT: OptionL10n = {
  name: ["format", "形式"],
  description: ["Image / embed", "画像 / 埋め込み"],
  choices: { image: ["Image", "画像"], embed: ["Embed", "埋め込み"] },
};

/** 코드의 명령 이름 → 번역. 설명은 운영봇에서 다듬은 한국어 설명(지금 코드 기본값)을 옮긴 것이다. */
export const COMMAND_L10N: Record<string, CommandL10n> = {
  프로필: {
    name: ["profile", "プロフィール"],
    description: ["View your maimai DX profile.", "自分の maimai DX プロフィールを表示します。"],
    options: { 유저: USER, 형식: FORMAT },
  },
  서클: {
    name: ["circle", "サークル"],
    description: ["View info on the circle you belong to.", "所属しているサークルの情報を表示します。"],
    options: { 유저: USER, 형식: FORMAT },
  },
  북마클릿: {
    name: ["bookmarklet", "ブックマークレット"],
    description: [
      "Setup guide for the Carol bot add-on bookmarklet (circle, area, options).",
      "キャロルボット追加ブックマークレット（サークル、ちほー、オプション）の導入ガイド。",
    ],
  },
  레이팅표: {
    name: ["b50", "レーティング対象曲"],
    description: ["Shows your B50 (rating target songs) as an image.", "レーティング対象曲を画像で出力します。"],
    options: {
      유저: USER,
      타입: {
        name: ["type", "種類"],
        description: ["Rating type", "レーティングの種類"],
        choices: {
          maimai: ["maimai DX", "maimai DX"],
          srating: ["S-Rating", "S-レーティング"],
          chunithm: ["CHUNITHM", "CHUNITHM"],
          sdvx: ["SOUND VOLTEX", "SOUND VOLTEX"],
          arcaea: ["Arcaea", "Arcaea"],
        },
      },
      날짜: {
        name: ["date", "日付"],
        description: ["Your B50 on a past date (YYYY-MM-DD)", "過去の日付のレーティング対象曲（YYYY-MM-DD）"],
      },
    },
  },
  성과: {
    name: ["results", "成果"],
    description: ["Daily results (the day starts at 04:00 KST)", "日ごとの成果（04:00 KST 区切り）"],
    options: {
      유저: USER,
      날짜: {
        name: ["date", "日付"],
        description: ["Date to look up (YYYY-MM-DD)", "表示する日付（YYYY-MM-DD）"],
      },
    },
  },
  운세: {
    name: ["fortune", "運勢"],
    description: ["Check today's fortune for each rating tier.", "今日のレーティング帯ごとの運勢を確認します。"],
  },
  설정: {
    name: ["settings", "設定"],
    description: ["Change your Carol bot settings on the web.", "Web でキャロルボットの個人設定を変更します。"],
  },
  게임설정: {
    name: ["game-options", "オプション"],
    description: [
      "Save your game options as presets and apply them right away on maimai DX NET.",
      "ゲームオプションをプリセットとして保存し、maimai DX NET ですぐに適用できます。",
    ],
  },
  공지설정: {
    name: ["news-settings", "お知らせ設定"],
    description: ["Posts official maimai news to a Discord channel. (Admins only)", "maimai 公式のお知らせを Discord チャンネルに投稿します。（管理者専用）"],
    options: {
      사이트: {
        name: ["site", "サイト"],
        description: ["News source", "お知らせの配信元"],
        choices: {
          jp: ["Japan (info-maimai.sega.jp)", "日本版 (info-maimai.sega.jp)"],
          intl: ["International (maimai.sega.com)", "海外版 (maimai.sega.com)"],
          x: ["Official X (@maimai_official)", "公式X (@maimai_official)"],
        },
      },
      채널: {
        name: ["channel", "チャンネル"],
        description: ["Channel to post news in", "お知らせを投稿するチャンネル"],
      },
      해제: {
        name: ["disable", "解除"],
        description: ["Turn off news from this site", "このサイトのお知らせをオフにする"],
      },
    },
  },
  검색: {
    name: ["search", "検索"],
    description: ["Search the songs in maimai DX.", "maimai DX の収録曲を検索します。"],
    options: {
      검색어: {
        name: ["query", "キーワード"],
        description: ["Song title or artist name (aliases work)", "曲名・アーティスト名（別名も可）"],
      },
      st_dx: {
        name: ["st_dx", "st_dx"],
        description: ["Chart type", "譜面の種類"],
        choices: { ST: ["STANDARD", "スタンダード"], DX: ["DX", "でらっくす"] },
      },
      유저: USER,
    },
  },
  상태: {
    name: ["status", "ステータス"],
    description: ["Check the bot's status.", "ボットの状態を確認します。"],
  },
  곡추천: {
    name: ["recommend", "おすすめ曲"],
    description: ["Recommends songs that suit you, based on the conditions you pick.", "条件に合わせて、自分に合った曲を自動でおすすめします。"],
  },
  랜덤: {
    name: ["random", "ランダム"],
    description: ["Recommends random songs that match your conditions.", "条件に合った曲をランダムにおすすめします。"],
  },
  지방: {
    name: ["area", "ちほー"],
    description: ["View your area progress.", "自分のちほー進行度を表示します。"],
  },
  문의: {
    name: ["report", "問い合わせ"],
    description: ["Send a bug report or question to the developers.", "バグ報告・問い合わせを開発者に送信します。"],
  },
  관리: {
    name: ["admin", "管理"],
    description: ["Opens the Carol bot admin page. (Admins only)", "キャロルボットの管理ページを開きます。（管理者専用）"],
  },
  목표: {
    name: ["goals", "目標"],
    description: ["Set goals and achieve them.", "目標を立てて達成します。"],
    options: { 유저: USER },
  },
  보면: {
    name: ["chart", "譜面"],
    description: ["Play back a chart.", "譜面を再生できます。"],
    options: {
      곡명: {
        name: ["song", "曲名"],
        description: ["Find by song title (aliases work)", "曲名で検索（別名も可）"],
      },
      시작: {
        name: ["start", "開始"],
        description: ["Preview start time (seconds)", "プレビューを始める時刻（秒）"],
      },
      파일: {
        name: ["file", "ファイル"],
        description: ["A .txt file in simai format", "simai 形式の .txt ファイル"],
      },
      난이도: {
        name: ["difficulty", "難易度"],
        description: ["Difficulty to play from the file", "ファイル内の難易度を指定"],
        choices: {
          1: ["BASIC", "BASIC"],
          2: ["ADVANCED", "ADVANCED"],
          3: ["EXPERT", "EXPERT"],
          4: ["MASTER", "MASTER"],
          5: ["Re:MASTER", "Re:MASTER"],
        },
      },
    },
  },
  레이팅계산기: {
    name: ["rating-calc", "レーティング計算"],
    description: [
      "Calculates song rating and total rating change from chart constant and achievement.",
      "譜面定数と達成率から単曲レートと合計レーティングの変化を計算します。",
    ],
    options: {
      상수: {
        name: ["constant", "定数"],
        description: ["Chart constant, a.k.a. internal level (e.g. 13.5)", "譜面定数（例：13.5）"],
      },
      달성률: {
        name: ["achievement", "達成率"],
        description: ["Achievement % (e.g. 100.5)", "達成率 %（例：100.5）"],
      },
      ap: {
        name: ["ap", "ap"],
        description: ["Whether you got AP", "AP かどうか"],
      },
    },
  },
  마이시프트: {
    name: ["maishift", "maishift"],
    description: ["Link or unlink your maishift account.", "maishift アカウントを連携・解除します。"],
    options: {
      연동: {
        name: ["link", "連携"],
        description: ["Link your maishift ID", "maishift の ID を連携します"],
        options: {
          아이디: {
            name: ["id", "id"],
            description: [
              "The ID in your maishift profile URL (maimai.shiftpsh.com/profile/ID)",
              "maishift プロフィール URL の ID（maimai.shiftpsh.com/profile/ID）",
            ],
          },
        },
      },
      해제: {
        name: ["unlink", "解除"],
        description: ["Unlink maishift.", "maishift 連携を解除します。"],
      },
    },
  },
  히스토리: {
    name: ["history", "レーティング推移"],
    description: ["View your rating and play count history.", "レーティングとプレイ回数の推移を表示します。"],
    options: {
      유저: USER,
      기간: {
        name: ["period", "期間"],
        description: ["Time range to show", "表示する期間"],
        choices: {
          all: ["All", "全期間"],
          version: ["Current version", "現バージョン"],
          365: ["1 year", "1年"],
          182: ["6 months", "6か月"],
          91: ["3 months", "3か月"],
          30: ["1 month", "1か月"],
          14: ["2 weeks", "2週間"],
          7: ["1 week", "1週間"],
        },
      },
    },
  },
  // 스탬프는 maishift API 가 나올 때까지 등록하지 않지만(src/maishift/features.ts) 켜면 바로 쓰도록 번역을 둔다.
  스탬프: {
    name: ["stamp-card", "スタンプカード"],
    description: ["Stamp card status (maishift)", "スタンプカードの状況（maishift）"],
    options: { 유저: USER },
  },
  사진관: {
    name: ["photo-studio", "写真館"],
    description: ["Make all of your images in one place at the photo studio.", "写真館ですべての画像を出力できます。"],
  },
  플레이트: {
    name: ["plate", "プレート"],
    description: ["View your version plate (極/将/神/舞舞/覇者) progress.", "制覇系プレート（極・将・神・舞舞・覇者）の進捗を表示します。"],
    options: {
      유저: USER,
      버전: {
        name: ["version", "バージョン"],
        description: ["Songs left in that version", "そのバージョンの残り曲"],
      },
      종류: {
        name: ["type", "種類"],
        description: ["Plate type (needs a version)", "プレートの種類（バージョン指定が必要）"],
        choices: {
          極: ["極", "極"],
          将: ["将", "将"],
          神: ["神", "神"],
          舞舞: ["舞舞", "舞舞"],
          覇者: ["覇者", "覇者"],
        },
      },
    },
  },
  플레이리스트: {
    name: ["playlist", "プレイリスト"],
    description: ["View public playlists on maishift.", "maishift で公開されているプレイリストを表示します。"],
    options: {
      이름: {
        name: ["name", "名前"],
        description: ["Enter a playlist number or URL", "プレイリスト番号または URL を入力"],
      },
      유저: {
        name: ["user", "ユーザー"],
        description: ["User whose records to show", "記録を表示するユーザー"],
      },
    },
  },
  도움말: {
    name: ["help", "ヘルプ"],
    description: ["Carol bot command guide", "キャロルボットのコマンド案内"],
  },
};

/** 메시지 컨텍스트 메뉴 명령 이름 → 번역(이름만 있다. 대소문자·공백을 쓸 수 있다). */
export const MESSAGE_COMMAND_L10N: Record<string, L10n> = {
  "이슈로 등록": ["Report as issue", "Issueとして登録"],
};

function localizeOptions(opts: OptionJson[], table: Record<string, OptionL10n> | undefined): OptionJson[] {
  return opts.map((op) => {
    const l = table?.[op.name];
    if (!l) return op;
    const out: OptionJson = { ...op, name_localizations: loc(l.name), description_localizations: loc(l.description) };
    if (op.choices?.length) {
      out.choices = op.choices.map((c) => {
        const n = l.choices?.[String(c.value)];
        return n ? { ...c, name_localizations: loc(n) } : c;
      });
    }
    if (op.options?.length) out.options = localizeOptions(op.options, l.options);
    return out;
  });
}

/** 코드의 명령 정의(toJSON)에 영어·일본어 이름·설명을 붙인다. 표에 없는 명령·옵션·선택지는 그대로 둔다. */
export function localizeCommand(json: CommandJson): CommandJson {
  const l = COMMAND_L10N[json.name];
  if (!l) return json;
  const out: CommandJson = { ...json, name_localizations: loc(l.name), description_localizations: loc(l.description) };
  if (json.options?.length) out.options = localizeOptions(json.options, l.options);
  return out;
}

/** 메시지 컨텍스트 메뉴 명령(설명이 없다)에 영어·일본어 이름을 붙인다. */
export function localizeMessageCommand<T extends { name: string }>(json: T): T & { name_localizations?: LocaleMap } {
  const l = MESSAGE_COMMAND_L10N[json.name];
  return l ? { ...json, name_localizations: loc(l) } : json;
}
