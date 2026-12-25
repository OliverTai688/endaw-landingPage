"use client";

import { createElement, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { ALLOWED_TAGS, DROPPED_TAGS, cleanHref, cleanSrc } from "@/lib/rich-text-rules";

/** 編輯器給連結的樣子，只有這幾個 class 留得下來 */
const LINK_CLASSES = new Set(["text-gold", "underline", "cursor-pointer"]);
/** 不在白名單、但本來就自成一段的：換成乾淨的 div，排版才不會黏在一起 */
const BLOCK_TAGS = new Set(["div", "section", "article", "figure", "header", "footer", "main", "aside", "table", "tr"]);
const MAX_DEPTH = 50;

function render(node: Node, key: number, depth: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE || depth > MAX_DEPTH) return null;

    const element = node as Element;
    const tag = element.localName;
    if (DROPPED_TAGS.has(tag)) return null;

    if (tag === "br" || tag === "hr") return createElement(tag, { key });
    if (tag === "img") {
        const src = cleanSrc(element.getAttribute("src"));
        if (!src) return null;
        return createElement("img", {
            key,
            src,
            alt: element.getAttribute("alt") ?? "",
            title: element.getAttribute("title") ?? undefined,
        });
    }

    const children = [...element.childNodes].map((child, i) => render(child, i, depth + 1));
    const props: Record<string, unknown> = { key };
    let name = tag;

    if (tag === "a") {
        const href = cleanHref(element.getAttribute("href"));
        if (href) {
            props.href = href;
            props.className = [...element.classList].filter((c) => LINK_CLASSES.has(c)).join(" ") || undefined;
            if (element.getAttribute("target") === "_blank") props.target = "_blank";
            props.rel = "noopener noreferrer nofollow";
        } else {
            name = "span";
        }
    } else if (tag === "ol") {
        const start = Number.parseInt(element.getAttribute("start") ?? "", 10);
        if (Number.isSafeInteger(start)) props.start = start;
    } else if (!ALLOWED_TAGS.has(tag)) {
        name = BLOCK_TAGS.has(tag) ? "div" : "span";
    }

    return createElement(name, props, ...children);
}

const subscribe = () => () => {};

/**
 * 顯示後台編輯器寫的內容。
 *
 * 不把 HTML 原樣塞進頁面：先在一份不會執行任何東西的文件裡解析，
 * 再照白名單一個一個重新組出來。伺服器端沒有解析器，先給純文字。
 */
export function RichText({ html, className }: { html: string | null | undefined; className?: string }) {
    const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
    const source = html ?? "";

    const content = useMemo(() => {
        if (!inBrowser) return source.replace(/<[^>]*>/g, " ");
        const body = new DOMParser().parseFromString(source, "text/html").body;
        return [...body.childNodes].map((node, i) => render(node, i, 0));
    }, [source, inBrowser]);

    return <div className={className}>{content}</div>;
}
