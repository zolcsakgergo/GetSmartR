import type { BrowserMemory } from "@getsmartr/memory";
import { AVATARS, isAvatar, isGeneratedName, rollIdentity } from "@getsmartr/rooms";
import { lang } from "./i18n.ts";

export interface Me {
  nickname: string;
  avatar: string;
}

/**
 * The kid's generated name and sticker, kept in this tab only. Names come from per-language lists, so a name
 * saved while the page was in the other language is replaced rather than shown in the wrong language.
 */
export function loadIdentity(memory: BrowserMemory): Me {
  const name = memory.get("name");
  const avatar = memory.get("avatar");
  if (
    memory.get("lang") === lang() &&
    typeof name === "string" &&
    isGeneratedName(name) &&
    typeof avatar === "string" &&
    isAvatar(avatar)
  )
    return { nickname: name, avatar };
  return reroll(memory);
}

export function reroll(memory: BrowserMemory): Me {
  const me = rollIdentity(lang());
  memory.set("name", me.nickname);
  memory.set("avatar", me.avatar);
  memory.set("lang", lang());
  return me;
}

/** Before a room assigns a seat, a sticker's fill follows its animal. */
export const avatarSeat = (avatar: string): number => Math.max(0, AVATARS.indexOf(avatar));
