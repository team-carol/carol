/** FC/AP·싱크 마크의 높낮이. 표기는 캐롤봇(DX NET)과 maishift 변환값이 같다: FC·FC+·AP·AP+, SYNC·FS·FS+·FDX·FDX+. */
export function fcRank(v: string | null | undefined): number {
  const x = (v ?? "").trim().toUpperCase().replace(/\s+/g, "");
  return x === "AP+" || x === "APP" ? 4 : x === "AP" ? 3 : x === "FC+" || x === "FCP" ? 2 : x === "FC" ? 1 : 0;
}

/** 순수 SYNC(1)는 같이 치기만 해도 붙는다. 성과로 치는 것은 FS(2) 이상. */
export function syncRank(v: string | null | undefined): number {
  const x = (v ?? "").trim().toUpperCase().replace(/\s+/g, "");
  return x === "FDX+" || x === "FDXP" ? 5 : x === "FDX" ? 4 : x === "FS+" || x === "FSP" ? 3 : x === "FS" ? 2 : x === "SYNC" || x === "S" ? 1 : 0;
}
