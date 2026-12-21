"use client";

import { BoardApp } from "@kiosk/board";

import { boardApi } from "@/lib/client/board-api";
import { realtime } from "@/lib/client/realtime";

export default function BoardPage() {
  return <BoardApp api={boardApi} realtime={realtime} />;
}
