"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const read = () => document.cookie.split("; ").includes("endaw_admin_hint=1");

/**
 * 要不要在畫面上顯示後台入口。
 * 只影響「看不看得到按鈕」；能不能進後台、能不能改資料，全部由伺服器決定。
 */
export function useAdminHint(): boolean {
    return useSyncExternalStore(subscribe, read, () => false);
}
