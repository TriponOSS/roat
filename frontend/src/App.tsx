import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { HugeiconsIcon } from "@hugeicons/react";
import QRCode from "react-qr-code";
import {
  Archive01Icon, ArrowTurnBackwardIcon, BellIcon, Cancel01Icon, Copy01Icon, Delete01Icon, Download01Icon,
  CheckIcon, Edit02Icon, File01Icon, GlobeIcon, InformationCircleIcon, LockIcon, Message01Icon, MoreHorizontalIcon, PaperclipIcon, PinIcon,
  PlusIcon, RefreshCwIcon, Search01Icon, SentIcon, Setting06Icon, Share01Icon, Shield01Icon,
  SlidersHorizontalIcon, SmileIcon, Upload01Icon, UserAdd01Icon, UserGroupIcon, UserIcon, ViewIcon,
} from "@hugeicons/core-free-icons";

// Hugeicons adapters keeping the Fi* call sites (size prop) unchanged.
type HugeIconData = ComponentProps<typeof HugeiconsIcon>["icon"];
function makeIcon(IconData: HugeIconData) {
  return function Icon({ size = 24, className }: { size?: number; className?: string }) {
    return <HugeiconsIcon icon={IconData} size={size} strokeWidth={2} className={className} />;
  };
}
const FiArchive = makeIcon(Archive01Icon);
const FiBell = makeIcon(BellIcon);
const FiCopy = makeIcon(Copy01Icon);
const FiCornerUpLeft = makeIcon(ArrowTurnBackwardIcon);
const FiDownload = makeIcon(Download01Icon);
const FiEdit2 = makeIcon(Edit02Icon);
const FiEye = makeIcon(ViewIcon);
const FiFileText = makeIcon(File01Icon);
const FiGlobe = makeIcon(GlobeIcon);
const FiInfo = makeIcon(InformationCircleIcon);
const FiLock = makeIcon(LockIcon);
const FiPaperclip = makeIcon(PaperclipIcon);
const FiPin = makeIcon(PinIcon);
const FiPinFill = makeIcon(PinIcon);
const FiPlus = makeIcon(PlusIcon);
const FiRefreshCw = makeIcon(RefreshCwIcon);
const FiSearch = makeIcon(Search01Icon);
const FiSend = makeIcon(SentIcon);
const FiSettings = makeIcon(Setting06Icon);
const FiShare2 = makeIcon(Share01Icon);
const FiShield = makeIcon(Shield01Icon);
const FiSliders = makeIcon(SlidersHorizontalIcon);
const FiSmile = makeIcon(SmileIcon);
const FiTrash2 = makeIcon(Delete01Icon);
const FiUpload = makeIcon(Upload01Icon);
const FiUser = makeIcon(UserIcon);
const FiUserPlus = makeIcon(UserAdd01Icon);
const FiUsers = makeIcon(UserGroupIcon);
const FiX = makeIcon(Cancel01Icon);
const FiCheck = makeIcon(CheckIcon);
const FiMessage = makeIcon(Message01Icon);
const FiMoreHorizontal = makeIcon(MoreHorizontalIcon);

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${on ? "bg-[#e5e5e5]" : "bg-white/15"}`}>
      <span className={`block w-5 h-5 rounded-full shadow transition-transform ${on ? "translate-x-5 bg-[#111111]" : "bg-white"}`} />
    </button>
  );
}

const SETTINGS_GROUPS: { label: string; items: { id: SettingsTab; label: string; icon: typeof FiUser }[] }[] = [
  { label: "Account", items: [
    { id: "general", label: "General", icon: FiUser },
    { id: "lock", label: "App lock", icon: FiLock },
    { id: "security", label: "Security", icon: FiShield },
  ] },
  { label: "Interface", items: [
    { id: "appearance", label: "Appearance", icon: FiEye },
    { id: "chats", label: "Chats", icon: FiMessage },
    { id: "notifications", label: "Notifications", icon: FiBell },
  ] },
  { label: "Network", items: [
    { id: "network", label: "Network", icon: FiGlobe },
  ] },
  { label: "Application", items: [
    { id: "advanced", label: "Advanced", icon: FiSliders },
    { id: "updates", label: "Updates", icon: FiRefreshCw },
    { id: "about", label: "About", icon: FiInfo },
  ] },
];

const SETTINGS_META: Record<SettingsTab, { title: string; desc: string }> = {
  general: { title: "General", desc: "Your display name and how people find you." },
  appearance: { title: "Appearance", desc: "Theme and text size across the app." },
  chats: { title: "Chats", desc: "Wallpaper, bubbles and ticks inside conversations." },
  notifications: { title: "Notifications", desc: "Desktop alerts for incoming messages and friend requests." },
  lock: { title: "App lock", desc: "PIN lock and auto-lock for this device." },
  network: { title: "Network", desc: "Relay nodes that carry your sealed mailboxes." },
  security: { title: "Security", desc: "Keys, fingerprints and device unlock." },
  advanced: { title: "Advanced", desc: "Backup, import and forget this account." },
  updates: { title: "Updates", desc: "App version and update checks from GitHub releases." },
  about: { title: "About", desc: "About roat and this build." },
};

interface Contact { userid: string; name: string; pending?: boolean; recipient_key_id?: string; sender_key_id?: string; relay_addr?: string | null; relay_state?: string }
interface GroupMemberDetail { userid: string; recipient_key_id: string; sender_key_id: string }
interface Group { group_id: string; name: string; accepted: boolean; members: string[]; members_detail?: GroupMemberDetail[]; owner_userid: string; revision: number; relay_state?: string }
interface FriendRequest { userid: string; name: string; ts: number; recipient_key_id?: string; sender_key_id?: string }
interface FileData { name: string; mime: string; size: number; data_b64: string }
interface Msg {
  id: string; dir: string; from_userid?: string; ts: number; body: string;
  delivered: boolean; sent?: boolean; read: boolean;
  reply_to?: string; reply_from?: string; reply_body?: string; forward_from?: string;
  file?: FileData; reactions?: Record<string, string>; edited?: boolean; deleted?: boolean; mentions?: string[];
}
interface Snapshot {
  unlocked: boolean; has_saved: boolean; auth_mode?: string;
  userid?: string; display_name?: string;
  recipient_key_id?: string; sender_key_id?: string;
  contacts?: Contact[]; groups?: Group[];
  history?: Record<string, Msg[]>;
  outbox_len?: number; nodes?: string[]; hubs?: string[];
  node_status?: { addr: string; state: "ok" | "err" | "unknown"; error?: string | null; at_ms: number }[];
  discovered?: { addr: string; type: string; capacity: number; region: string }[];
  pinned?: string[]; archived?: string[]; typing?: string[]; auto_available?: boolean;
  friend_requests?: FriendRequest[];
  ui_locked?: boolean; lock_enabled?: boolean; lock_timeout_sec?: number;
}
interface PendingFile { name: string; mime: string; size: number; data_b64: string }
interface Entry {
  conv: string; title: string; avatarId: string; isGroup: boolean;
  last?: Msg; unread: number; pinned: boolean; archived: boolean;
  group?: Group; contact?: Contact; relayState?: string;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(cmd, args);
}
function shortId(id: string): string {
  return id.length > 18 ? `${id.slice(0, 10)}...${id.slice(-6)}` : id;
}
function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function fmtListTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}
function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yest = new Date(now); yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}

// Generated 12x12 profile pictures: a symmetric pixel pattern and color
// palette derived deterministically from the user ID (same ID -> same
// picture everywhere, no uploaded image needed).
function seededRng(seedStr: string) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16;
  return function next(): number {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}
function generatedAvatar(userid: string) {
  const rng = seededRng(userid || "?");
  const hue = Math.floor(rng() * 360);
  const hue2 = (hue + 120 + Math.floor(rng() * 120)) % 360;
  const bg = `hsl(${hue} 58% 40%)`;
  const fgA = `hsl(${hue2} 85% 68%)`;
  const fgB = `hsl(${(hue + 180) % 360} 85% 74%)`;
  const cells: { x: number; y: number; fill: string }[] = [];
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 6; x++) {
      if (rng() < 0.44) {
        const fill = rng() < 0.72 ? fgA : fgB;
        cells.push({ x, y, fill });
        cells.push({ x: 11 - x, y, fill });
      }
    }
  }
  return { bg, cells };
}
function Avatar({ userid, size = 40 }: { name?: string; userid: string; size?: number }) {
  const { bg, cells } = useMemo(() => generatedAvatar(userid), [userid]);
  return (
    <span className="rounded-md overflow-hidden shrink-0 select-none inline-block" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" style={{ display: "block" }}>
        <rect x={0} y={0} width={12} height={12} fill={bg} />
        {cells.map((c, i) => (<rect key={i} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />))}
      </svg>
    </span>
  );
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function isNewerVersion(latest: string, current: string): boolean {
  const a = latest.split(".").map((n) => parseInt(n, 10) || 0);
  const b = current.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}
function Rings({ small = false }: { small?: boolean }) {
  const rings = small ? ["inset-0", "inset-3", "inset-6"] : ["inset-0", "inset-6", "inset-12", "inset-[72px]"];
  return (
    <div className={`relative ${small ? "w-28 h-28" : "w-72 h-72"} pointer-events-none select-none`} aria-hidden="true">
      {rings.map((r) => (<span key={r} className={`absolute ${r} rounded-full border border-white/[0.05]`} />))}
      <span className="absolute left-1/2 top-1/2 w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#e5e5e5]" />
    </div>
  );
}


type Modal = "card" | "add" | "settings" | "info" | "forward" | "group" | "addnode" | "addhub" | "profile" | null;
type SettingsTab = "general" | "appearance" | "chats" | "notifications" | "lock" | "network" | "security" | "advanced" | "updates" | "about";
type CtxMenu = { x: number; y: number; kind: "msg" | "chat"; conv: string; msg?: Msg } | null;
const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "😡", "🔥", "👏", "🙏", "💯"];
const EMOJI_CATS: { name: string; emojis: [string, string][] }[] = [
  { name: "Smileys", emojis: [["😀","grinning face"],["😃","grinning big eyes"],["😄","smiling face"],["😁","beaming"],["😆","laughing squint"],["😅","sweat smile"],["🤣","rofl tears"],["😂","joy tears"],["🙂","slight smile"],["🙃","upside down"],["🫠","melting"],["😉","wink"],["😊","blushing smile"],["😇","angelic"],["🥰","smiling hearts"],["😍","heart eyes"],["🤩","star struck"],["😘","blowing kiss"],["😗","kissing"],["😚","kissing closed eyes"],["😋","yum tongue"],["😛","tongue out"],["😜","winking tongue"],["🤪","zany"],["😝","squinting tongue"],["🤑","money face"],["🤗","hugs"],["🤭","hand over mouth"],["🫢","face with open eyes"],["🫣","peeking"],["🤫","shushing"],["🤔","thinking"],["🫡","saluting"],["🤨","raised eyebrow"],["😐","neutral"],["😑","expressionless"],["😶","faceless"],["😶‍🌫️","in clouds"],["😏","smirk"],["😒","unamused"],["🙄","eye roll"],["😬","grimace"],["😮‍💨","exhaling"],["😌","relieved"],["😔","pensive"],["😪","sleepy face"],["🤤","drooling"],["😴","sleep"],["😷","mask"],["🤒","thermometer"],["🤕","bandage head"],["🤢","nauseated"],["🤮","vomiting"],["🥵","hot face"],["🥶","cold face"],["🥴","woozy"],["😵","dizzy"],["😵‍💫","spiraling"],["🤯","mind blown"],["🤠","cowboy"],["🥳","party face"],["🥸","disguised"],["😎","sunglasses"],["🤓","nerd"],["🧐","monocle"],["😕","confused"],["😟","worried"],["🙁","slightly frowning"],["🫤","sideways mouth"],["😮","surprised open mouth"],["😯","hushed"],["😲","astonished"],["😳","flushed"],["🥺","pleading"],["🥹","holding tears"],["😦","frowning open"],["😧","anguished"],["😨","fearful"],["😰","anxious sweat"],["😥","sad relieved"],["😢","cry"],["😭","loudly crying"],["😱","scream"],["😖","confounded"],["😣","persevering"],["😞","disappointed"],["😓","downcast sweat"],["😩","weary"],["😫","tired"],["🥱","yawning"],["😤","triumph"],["😡","red angry"],["😠","angry"],["🤬","swearing"],["😈","smiling devil"],["👿","angry devil"],["💀","skull"],["💩","poop pile"],["🤡","clown"],["👹","ogre"],["👺","goblin"],["👻","ghost"],["👽","alien"],["🤖","robot"],["😺","smiling cat"],["😸","grinning cat"],["😹","joy cat"],["😻","heart eyes cat"],["😼","wry cat"],["😽","kissing cat"],["🙀","weary cat"],["😿","crying cat"],["😾","pouting cat"]] },
  { name: "Gestures", emojis: [["👍","thumbs up"],["👎","thumbs down"],["👊","fist bump"],["✊","raised fist"],["🤛","left fist"],["🤜","right fist"],["👏","clap"],["🙌","hands up"],["👐","open hands"],["🤲","palms up"],["🤝","handshake"],["🙏","pray folded hands"],["✍️","writing hand"],["💅","nail polish"],["🤳","selfie"],["💪","muscle"],["🦾","mechanical arm"],["🦿","mechanical leg"],["🦵","leg"],["🦶","foot"],["👂","ear"],["🦻","ear with hearing aid"],["👃","nose"],["🧠","brain"],["🫀","anatomical heart"],["🫁","lungs"],["🦷","tooth"],["🦴","bone"],["👀","eyes"],["👁️","eye"],["👁️‍🗨️","eye in bubble speech"],["👅","tongue"],["👄","mouth"],["🫦","biting lip"],["👶","baby"],["🧒","child"],["👦","boy"],["👧","girl"],["🧑","person"],["👱","blond person"],["👨","man"],["🧔","bearded man"],["👨‍🦰","red hair man"],["👨‍🦱","curly hair man"],["👨‍🦳","white hair man"],["👨‍🦲","bald man"],["👩","woman"],["👩‍🦰","red hair woman"],["👩‍🦱","curly hair woman"],["👩‍🦳","white hair woman"],["👩‍🦲","bald woman"],["🧓","older person"],["👴","old man"],["👵","old woman"],["🙍","frowning person"],["🙎","pouting person"],["🙅","gesturing no"],["🙆","gesturing ok"],["💁","tipping hand"],["🙋","raising hand"],["🧏","deaf person"],["🙇","bowing"],["🤦","facepalm"],["🤷","shrugging"],["🧑‍⚕️","health worker"],["🧑‍🎓","student"],["🧑‍🏫","teacher"],["🧑‍🍳","cook"],["🧑‍🌾","farmer"],["🧑‍💻","technologist"],["🧑‍🎨","artist"],["🧑‍🚀","astronaut"],["🧑‍🚒","firefighter"],["👮","police officer"],["🕵️","detective"],["💂","guard"],["🥷","ninja"],["👷","construction worker"],["🫅","person with crown"],["🤴","prince"],["👸","princess"],["👳","person with turban"],["👲","person with skullcap"],["🧕","person with headscarf"],["🤵","person in tuxedo"],["👰","bride with veil"],["🤰","pregnant woman"],["🫃","pregnant man"],["🤱","breastfeeding"],["👼","angel baby"],["🎅","Santa"],["🤶","Mrs Claus"],["🦸","superhero"],["🦹","supervillain"],["🧙","mage"],["🧚","fairy"],["🧛","vampire"],["🧜","merperson"],["🧝","elf"],["🧞","genie"],["🧟","zombie"]] },
  { name: "Hands", emojis: [["👋","wave"],["🤚","raised back of hand"],["🖐️","hand with fingers splayed"],["✋","raised hand"],["🖖","vulcan salute"],["🫰","hand with index finger and thumb crossed"],["🫱","rightwards hand"],["🫲","leftwards hand"],["🫳","palm down hand"],["🫴","palm up hand"],["🫏","donkey hands skip"],["👌","ok hand"],["🤌","pinched fingers"],["🤏","pinching hand"],["✌️","victory"],["🤞","crossed fingers"],["🫰","crossed fingers heart"],["🤟","love-you gesture"],["🤘","rock horns"],["🤙","call me hand"],["👈","backhand pointing left"],["👉","backhand pointing right"],["👆","backhand pointing up"],["🖕","middle finger"],["👇","backhand pointing down"],["☝️","index pointing up"],["🫵","index pointing at viewer"],["👍","thumb up"],["👎","thumb down"],["✊","raised fist"],["👊","oncoming fist"],["🫶","heart hands"],["👐","open hands"],["🙏","folded hands"]] },
  { name: "Hearts", emojis: [["❤️","red heart"],["🧡","orange heart"],["💛","yellow heart"],["💚","green heart"],["💙","blue heart"],["💜","purple heart"],["🖤","black heart"],["🤍","white heart"],["🤎","brown heart"],["💔","broken heart"],["❣️","heart exclamation"],["💕","two hearts"],["💞","revolving hearts"],["💓","beating heart"],["💗","growing heart"],["💖","sparkling heart"],["💘","heart with arrow"],["💝","heart with ribbon"],["💟","heart decoration"],["♥️","heart suit"],["💯","hundred points"],["🔥","fire"],["✨","sparkles"],["⭐","star"],["💥","collision"],["💫","dizzy star"],["❤️‍🔥","heart on fire"],["❤️‍🩹","mending heart"]] },
  { name: "Animals", emojis: [["🐶","dog face"],["🐱","cat face"],["🐭","mouse face"],["🐹","hamster face"],["🐰","rabbit face"],["🦊","fox face"],["🦝","raccoon"],["🐻","bear face"],["🐻‍❄️","polar bear"],["🐨","koala"],["🐼","panda"],["🐻‍❌","skip"],["🦥","sloth"],["🦦","otter"],["🦨","skunk"],["🦘","kangaroo"],["🦡","badger"],["🐾","paw prints"],["🦃","turkey"],["🐔","chicken"],["🐓","rooster"],["🐣","hatching chick"],["🐥","baby chick"],["🐤","front chick"],["🐦","bird"],["🐧","penguin"],["🕊️","dove"],["🦅","eagle"],["🦆","duck"],["🦢","swan"],["🦉","owl"],["🦤","dodo"],["🪶","feather"],["🦩","flamingo"],["🦚","peacock"],["🦜","parrot"],["🦢","swan alt"],["🪽","wing"],["🪿","goose"],["🐸","frog"],["🐊","crocodile"],["🐢","turtle"],["🦎","lizard"],["🐍","snake"],["🐲","dragon face"],["🐉","dragon"],["🦕","sauropod"],["🦖","T-rex"],["🦓","zebra"],["🦒","giraffe"],["🦣","mammoth"],["🦘","kangaroo alt"],["🐃","water buffalo"],["🐄","cow"],["🐂","ox"],["🐆","leopard"],["🐅","tiger"],["🐯","tiger face"],["🦁","lion"],["🐮","cow face"],["🐷","pig face"],["🐽","pig nose"],["🐖","pig"],["🐗","boar"],["🐵","monkey face"],["🐒","monkey"],["🐔","chicken alt"],["🐣","hatching alt"],["🐴","horse face"],["🦄","unicorn"],["🐝","bee"],["🪱","worm"],["🦋","butterfly"],["🐌","snail"],["🐞","ladybug"],["🐜","ant"],["🪰","fly"],["🪲","beetle"],["🪳","cockroach"],["🦟","mosquito"],["🦗","cricket"],["🕷️","spider"],["🦂","scorpion"],["🐙","octopus"],["🦑","squid"],["🦐","shrimp"],["🦞","lobster"],["🦀","crab"],["🐡","blowfish"],["🐠","tropical fish"],["🐟","fish"],["🐬","dolphin"],["🦈","shark"],["🐳","whale"],["🐋","whale alt"],["🐳","spouting whale"],["🐊","crocodile alt"],["🐅","tiger alt"],["🐆","leopard alt"],["🦓","zebra alt"],["🦍","gorilla"],["🦧","orangutan"],["🐘","elephant"],["🦣","mammoth alt"],["🦏","rhinoceros"],["🦛","hippopotamus"],["🐪","camel"],["🐫","two humps camel"],["🦙","llama"],["🦌","deer"],["🐩","poodle"],["🐕","dog"],["🦮","guide dog"],["🐕‍🦺","service dog"],["🐈","cat"],["🐈‍⬛","black cat"],["🐇","rabbit"],["🐿️","chipmunk"],["🦔","hedgehog"],["🦇","bat"],["🐻","bear"],["🐺","wolf"],["🐶","dog alt"]] },
  { name: "Nature", emojis: [["🌹","rose"],["🌻","sunflower"],["🌸","cherry blossom"],["🌺","hibiscus"],["🌷","tulip"],["🌼","blossom"],["🌱","seedling"],["🪴","potted plant"],["🌲","evergreen tree"],["🌳","deciduous tree"],["🌴","palm tree"],["🌵","cactus"],["🌾","sheaf of rice"],["🌿","herb"],["🍀","four leaf clover"],["🍁","maple leaf"],["🍂","fallen leaf"],["🍃","leaf fluttering"],["🪺","nest with eggs"],["🪹","empty nest"],["🍄","mushroom"],["🪸","coral"],["🌍","earth europe africa"],["🌎","earth americas"],["🌏","earth asia australia"],["🌐","globe meridians"],["☀️","sun"],["🌙","crescent moon"],["⭐","star alt"],["🌟","glowing star"],["💫","dizzy alt"],["⚡","lightning"],["☄️","comet"],["🔥","flame alt"],["🌈","rainbow"],["❄️","snowflake"],["☃️","snowman"],["⛄","snowman without snow"],["🌊","wave"],["💧","droplet"],["💦","sweat droplets"],["☔","umbrella rain"],["🌧️","rain cloud"],["🌩️","lightning cloud"],["🌦️","sun behind rain cloud"],["🌤️","sun behind small cloud"],["⛅","sun behind cloud"],["🌥️","cloud behind sun"],["☁️","cloud"],["🌫️","fog"],["🌬️","wind face"],["🌪️","tornado"],["🌋","volcano"],["🏔️","snow capped mountain"],["⛰️","mountain"],["🏖️","beach umbrella"],["🏝️","desert island"],["🏜️","desert"],["🌅","sunrise"],["🌆","city dusk"],["🌇","sunset"],["🌉","bridge night"],["♨️","hot springs"],["🗻","mount fuji"]] },
  { name: "Food", emojis: [["🍕","pizza"],["🍔","hamburger"],["🍟","french fries"],["🌭","hot dog"],["🍿","popcorn"],["🧂","salt"],["🥨","pretzel"],["🥯","bagel"],["🥞","pancakes"],["🧇","waffle"],["🧀","cheese"],["🍖","meat on bone"],["🍗","poultry leg"],["🥩","cut of meat"],["🍳","cooking egg"],["🍔","burger alt"],["🍕","pizza alt"],["🌮","taco"],["🌯","burrito"],["🥙","stuffed flatbread"],["🧆","falafel"],["🥚","egg"],["🍲","pot of food"],["🥘","shallow pan of food"],["🍛","curry rice"],["🍜","steaming bowl"],["🍝","spaghetti"],["🍠","roasted sweet potato"],["🍢","oden"],["🍣","sushi"],["🍱","bento box"],["🍘","rice cracker"],["🍙","rice ball"],["🍚","cooked rice"],["🍛","curry alt"],["🍥","fish cake swirl"],["🥠","fortune cookie"],["🥮","moon cake"],["🍡","dango"],["🍧","shaved ice"],["🍨","ice cream"],["🍦","soft ice cream"],["🥧","pie"],["🍰","shortcake"],["🎂","birthday cake"],["🍮","custard"],["🍭","lollipop"],["🍬","candy"],["🍫","chocolate bar"],["🍩","donut"],["🍪","cookie"],["🍯","honey pot"],["🍎","red apple"],["🍐","pear"],["🍊","tangerine"],["🍋","lemon"],["🍌","banana"],["🍉","watermelon"],["🍇","grapes"],["🍓","strawberry"],["🫐","blueberries"],["🍒","cherries"],["🍑","peach"],["🥭","mango"],["🍍","pineapple"],["🥥","coconut"],["🥝","kiwi"],["🍅","tomato"],["🍆","eggplant"],["🥑","avocado"],["🥦","broccoli"],["🥬","leafy green"],["🥒","cucumber"],["🌶️","hot pepper"],["🫑","bell pepper"],["🌽","ear of corn"],["🥕","carrot"],["🫒","olive"],["🧄","garlic"],["🧅","onion"],["🥔","potato"],["🍠","sweet potato alt"],["🫘","beans"],["🥜","peanuts"],["🌰","chestnut"],["🫚","ginger"],["🫛","pea pod"],["☕","coffee"],["🫖","teapot"],["🍵","teacup"],["🍶","sake"],["🍾","champagne bottle"],["🍷","wine glass"],["🍸","cocktail glass"],["🍹","tropical drink"],["🍺","beer mug"],["🍻","clinking beers"],["🥂","clinking glasses"],["🥃","tumbler glass"],["🫗","pouring liquid"],["🥤","cup with straw"],["🧋","bubble tea"],["🧃","beverage box"],["🧉","mate"],["🧊","ice"],["🥛","glass of milk"],["🍼","baby bottle"],["🫙","jar"]] },
  { name: "Activities", emojis: [["⚽","soccer ball"],["🏀","basketball"],["🏈","american football"],["⚾","baseball"],["🥎","softball"],["🎾","tennis"],["🏐","volleyball"],["🏉","rugby football"],["🥏","flying disc"],["🎱","pool billiards"],["🪀","yo-yo"],["🏓","ping pong"],["🏸","badminton"],["🏒","ice hockey"],["🏑","field hockey"],["🥍","lacrosse"],["🏏","cricket game"],["🥏","frisbee alt"],["🪃","boomerang"],["🥅","goal net"],["⛳","flag in hole"],["🪁","kite"],["🏹","bow and arrow"],["🎣","fishing pole"],["🤿","diving mask"],["🎽","running shirt"],["🎿","skis"],["🛷","sled"],["🥌","curling stone"],["🎯","direct hit target"],["🪂","parachute"],["🏆","trophy"],["🏅","sports medal"],["🥇","first place medal"],["🥈","second place medal"],["🥉","third place medal"],["🏵️","rosette"],["🎖️","military medal"],["🎗️","reminder ribbon"],["🎫","ticket"],["🎟️","admission tickets"],["🎪","circus tent"],["🤹","juggling"],["🤺","fencing"],["🤼","wrestlers"],["🤽","water polo"],["🤾","handball"],["🏇","horse racing"],["🧖","sauna"],["🏌️","golfer"],["🏄","surfer"],["🚣","rowboat person"],["🏊","swimmer"],["⛹️","person bouncing ball"],["🏋️","weight lifter"],["🚴","bicyclist"],["🚵","mountain bicyclist"],["🤸","cartwheeling"],["🤫","shushing alt"],["🤾","handball alt"],["🎮","video game"],["🕹️","joystick"],["🎲","game die"],["♟️","pawn"],["🎰","slot machine"],["🧩","puzzle piece"]] },
  { name: "Travel", emojis: [["🚗","automobile"],["🚕","taxi"],["🚙","sport utility vehicle"],["🚌","bus"],["🚎","trolleybus"],["🏎️","racing car"],["🚓","police car"],["🚑","ambulance"],["🚒","fire truck"],["🚐","minibus"],["🛻","pickup truck"],["🚚","delivery truck"],["🚛","articulated lorry"],["🚜","tractor"],["🏍️","motorcycle"],["🛵","motor scooter"],["🚲","bicycle"],["🛴","kick scooter"],["🛶","canoe"],["⛵","sailboat"],["🚤","speedboat"],["⛴️","ferry"],["🛳️","passenger ship"],["🚀","rocket"],["🛸","flying saucer"],["🚁","helicopter"],["✈️","airplane"],["🛩️","small airplane"],["🛫","airplane departure"],["🛬","airplane arrival"],["🪂","parachute alt"],["💺","seat"],["🚠","mountain cableway"],["🚡","aerial tramway"],["🛰️","satellite"],["🛎️","bellhop bell"],["🧳","luggage"],["⌛","hourglass done"],["⏳","hourglass not done"],["⌚","watch"],["⏰","alarm clock"],["⏱️","stopwatch"],["⏲️","timer clock"],["🕰️","mantelpiece clock"],["🕛","twelve oclock"],["🕐","one oclock"],["🕑","two oclock"],["🏠","house"],["🏡","house with garden"],["🏢","office building"],["🏣","japanese post office"],["🏤","post office"],["🏥","hospital"],["🏦","bank"],["🏨","hotel"],["🏪","convenience store"],["🏫","school"],["🏬","department store"],["🏭","factory"],["🏯","japanese castle"],["🏰","castle"],["💒","wedding chapel"],["🗼","tokyo tower"],["🗽","statue of liberty"],["⛩️","shinto shrine"],["🕌","mosque"],["🛕","hindu temple"],["🏖️","beach umbrella alt"],["🏝️","desert island alt"],["🏜️","desert alt"],["🗻","mount fuji alt"],["⛱️","umbrella ground"],["🎢","roller coaster"],["🎡","ferris wheel"],["🚂","locomotive"],["🚃","railway car"],["🚄","high speed train"],["🚅","bullet train"],["🚆","train"],["🚇","metro"],["🚈","light rail"],["🚊","tram"],["🚞","mountain railway"],["🚋","tram car"],["🚍","oncoming bus"],["🚎","oncoming trolleybus"],["🚐","oncoming bus alt"],["🚑","oncoming ambulance alt"],["🚒","oncoming fire engine alt"],["🚓","oncoming police car alt"],["🚔","police car alt"],["🚍","bus alt"]] },
  { name: "Objects", emojis: [["⌚","watch alt"],["📱","mobile phone"],["📲","mobile phone with arrow"],["💻","laptop"],["⌨️","keyboard"],["🖥️","desktop computer"],["🖨️","printer"],["🖱️","computer mouse"],["🖲️","trackball"],["🕹️","joystick alt"],["🗜️","clamp"],["💾","floppy disk"],["💿","optical disk"],["📀","dvd"],["🧮","abacus"],["📷","camera"],["📸","camera with flash"],["📹","video camera"],["🎥","movie camera"],["📽️","film projector"],["🎞️","film frames"],["📞","telephone receiver"],["☎️","telephone"],["📟","pager"],["📠","fax machine"],["📺","television"],["📻","radio"],["🎙️","studio microphone"],["🎚️","level slider"],["🎛️","control knobs"],["🧭","compass"],["⏱️","stopwatch alt"],["⏰","alarm clock alt"],["⏳","sandglass alt"],["📡","satellite antenna"],["🔋","battery"],["🔌","electric plug"],["🔦","flashlight"],["🕯️","candle"],["🪔","diya lamp"],["🧯","fire extinguisher"],["🛢️","oil drum"],["💸","money with wings"],["💵","dollar banknote"],["💴","yen banknote"],["💶","euro banknote"],["💷","pound banknote"],["🪙","coin"],["💰","money bag"],["💳","credit card"],["💎","gem stone"],["⚖️","balance scale"],["🪜","ladder"],["🦯","probing cane"],["🦮","guide dog"],["🧯","extinguisher alt"],["🔧","wrench"],["🔨","hammer"],["⚒️","hammer and pick"],["🛠️","hammer and wrench"],["⛏️","pick"],["🪓","axe"],["🪚","saw"],["🔩","nut and bolt"],["⚙️","gear"],["🪤","mouse trap"],["🧱","brick"],["🪨","rock"],["🪵","wood"],["🛎️","bellhop bell alt"],["🧳","luggage alt"],["📮","mailbox with prolonged flags"],["📪","closed mailbox with lowered flag"],["📫","closed mailbox with raised flag"],["📬","open mailbox with raised flag"],["📭","open mailbox with lowered flag"],["📦","package"],["🏷️","label"],["🛒","shopping cart"],["📫","mailbox alt"],["📥","inbox tray"],["📤","outbox tray"],["📨","incoming envelope"],["✉️","envelope"],["📧","e-mail envelope"],["💌","love letter"],["📩","envelope with arrow"],["📨","incoming alt"],["📫","mailbox flagged"],["📪","mailbox lowered"],["📬","mailbox open"],["📭","mailbox empty"],["📮","postbox"],["📯","postal horn"],["📜","scroll"],["📃","page with curl"],["📑","bookmark tabs"],["🔖","bookmark"],["🏷️","tag"],["💰","money bag alt"],["🧧","red envelope"],["🎀","ribbon"],["🎁","wrapped gift"],["🎈","balloon"],["🎏","carp streamer"],["🎊","confetti ball"],["🎉","party popper"],["🎂","birthday cake alt"],["🍰","shortcake alt"],["🍮","custard alt"],["🍭","lollipop alt"],["💣","bomb"],["🔮","crystal ball"],["🧿","evil eye amulet"],["🔮","crystal alt"],["🪬","hamsa"],["📿","prayer beads"],["💈","barber pole"],["⚗️","alembic"],["🔬","microscope"],["🔭","telescope"],["📡","satellite dish"],["💉","syringe"],["🩸","drop of blood"],["💊","pill"],["🩹","adhesive bandage"],["🩺","stethoscope"],["🩼","crutch"],["🛎️","service bell"],["🚪","door"],["🛗","elevator"],["🪟","window"],["🛏️","bed"],["🛋️","couch and lamp"],["🪑","chair"],["🚽","toilet"],["🪠","plunger"],["🚿","shower"],["🛁","bathtub"],["🪤","trap alt"],["🪒","razor"],["🧴","lotion bottle"],["🧷","safety pin"],["🧹","broom"],["🧺","basket"],["🧻","roll toilet paper"],["🪣","bucket"],["🧼","soap"],["🫧","bubbles"],["🪥","toothbrush"]] },
  { name: "Symbols", emojis: [["❤️","heart alt"],["💔","broken heart alt"],["💯","hundred alt"],["💢","anger symbol"],["💥","collision alt"],["💫","dizzy alt"],["💦","sweat droplets alt"],["💨","dashing away"],["🕳️","hole"],["💬","speech balloon"],["👁️‍🗨️","eye speech bubble"],["🗨️","left speech bubble"],["🗯️","right anger bubble"],["💭","thought balloon"],["💤","zzz sleep"],["👋","wave alt"],["♨️","hot springs"],["♻️","recycling symbol"],["⚜️","fleur-de-lis"],["🔱","trident emblem"],["📛","name badge"],["🔰","japanese beginner symbol"],["⭕","red circle"],["✅","check mark button"],["☑️","ballot box check"],["✔️","check mark"],["❌","cross mark"],["❎","cross mark button"],["➕","plus"],["➖","minus"],["➗","divide"],["➰","curly loop"],["➿","double curly loop"],["〽️","part alternation mark"],["✳️","eight spoked asterisk"],["✴️","eight pointed star"],["❄️","snowflake alt"],["❇️","sparkle"],["©️","copyright"],["®️","registered"],["™️","trade mark"],["🔟","keycap 10"],["🔢","input numbers"],["🔣","input symbols"],["🔤","input latin letters"],["🅰️","a button"],["🆎","ab button"],["🅱️","b button"],["🆑","cl button"],["🆘","sos button"],["🆔","id button"],["♿","wheelchair symbol"],["🚹","mens room"],["🚺","womens room"],["🚻","restroom"],["🚮","litter in bin symbol"],["🚰","potable water"],["♻️","recycle alt"],["⚠️","warning"],["🚸","children crossing"],["🔱","trident alt"],["⚛️","atom symbol"],["🈳","japanese vacant button"],["🈐","concealed"],["🈑","japanese reserved button"],["🈒","japanese bargain button"],["🈓","japanese discount button"],["🈔","japanese free of charge button"],["🈕","japanese prohibited button"],["🈖","japanese acceptable button"],["🈗","japanese application fee button"],["🈘","japanese passing grade button"],["🈙","japanese congratulations button"],["🈚","japanese secret button"],["🈛","japanese congratulations alt"],["🈜","japanese secret alt"],["🈝","japanese coral button"],["🈞","free button"],["🈟","cool button"],["🈠","new button"],["🈡","ng button"],["🈢","ok button"],["🈣","parking meter alt"],["🈤","a button katakana"],["🈥","sa button"],["🈦","u5 button"],["🈧","u7 button"],["🈨","min button"],["🈩","u55 button"],["🈪","u6 button"],["🈫","u8 button"],["🈬","u9 button"],["🈭","u10 button"],["🈮","u11 button"],["🈯","u12 button"],["🈰","u13 button"],["🈱","u14 button"],["🈲","prohibited alt"],["✅","green check alt"],["♥️","heart suit alt"],["♦️","diamond suit"],["♣️","club suit"],["♠️","spade suit"],["🃏","joker"],["🀄","mahjong red dragon"],["🎴","flower playing cards"],["🔴","red circle alt"],["🟠","orange circle"],["🟡","yellow circle"],["🟢","green circle"],["🔵","blue circle"],["🟣","purple circle"],["🟤","brown circle"],["⚫","black circle"],["⚪","white circle"],["🟥","red square"],["🟧","orange square"],["🟨","yellow square"],["🟩","green square"],["🟦","blue square"],["🟪","purple square"],["🟫","brown square"],["⬛","black large square"],["⬜","white large square"],["◼️","black medium square"],["◻️","white medium square"],["▪️","black small square"],["▫️","white small square"],["🔶","large orange diamond"],["🔷","large blue diamond"],["🔸","small orange diamond"],["🔹","small blue diamond"],["🔺","red triangle up"],["🔻","red triangle down"],["💠","flower diamond"],["🔘","radio button"],["🔳","white square button"],["🔲","black square button"]] },
];
const MAX_FILE = 512 * 1024;

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const [step, setStep] = useState(0);
  const [phrase, setPhrase] = useState("");
  const [savedPhrase, setSavedPhrase] = useState(false);
  const [unlockPhrase, setUnlockPhrase] = useState("");
  const [lockPinInput, setLockPinInput] = useState("");
  const [pinNew, setPinNew] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinCurrent, setPinCurrent] = useState("");
  const [resetArmed, setResetArmed] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [settingsSearch, setSettingsSearch] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">(() => { try { return localStorage.getItem("roat_theme") === "light" ? "light" : "dark"; } catch { return "dark"; } });
  const [wallpaper, setWallpaper] = useState(() => { try { return localStorage.getItem("roat_wallpaper") !== "0"; } catch { return true; } });
  const [densityCompact, setDensityCompact] = useState(() => { try { return localStorage.getItem("roat_density") === "compact"; } catch { return false; } });
  const [fontSize, setFontSize] = useState(() => { try { return localStorage.getItem("roat_fontsize") || "16px"; } catch { return "16px"; } });
  const [showStatus, setShowStatus] = useState(() => { try { return localStorage.getItem("roat_show_status") !== "0"; } catch { return true; } });
  const [chatLayout, setChatLayout] = useState<"normal" | "oneway">(() => { try { return localStorage.getItem("roat_chat_layout") === "oneway" ? "oneway" : "normal"; } catch { return "normal"; } });
  const [notifEnabled, setNotifEnabled] = useState(() => { try { return localStorage.getItem("roat_notif") !== "0"; } catch { return true; } });
  const [notifPreview, setNotifPreview] = useState(() => { try { return localStorage.getItem("roat_notif_preview") !== "0"; } catch { return true; } });
  const [autoUpdate, setAutoUpdate] = useState(() => { try { return localStorage.getItem("roat_auto_update") !== "0"; } catch { return true; } });
  const [importText, setImportText] = useState("");
  const [importName, setImportName] = useState("");
  const [importArmed, setImportArmed] = useState(false);
  const [restorePhrase, setRestorePhrase] = useState("");
  const [wizardRestore, setWizardRestore] = useState(false);
  const [displayName, setDisplayName] = useState("");

  const [selected, setSelected] = useState("");
  const [composer, setComposer] = useState("");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [cardText, setCardText] = useState("");
  const [addCard, setAddCard] = useState("");
  const [addName, setAddName] = useState("");
  const [relayText, setRelayText] = useState("");
  const [hubText, setHubText] = useState("");
  const [nodeAddrInput, setNodeAddrInput] = useState("");
  const [hubAddrInput, setHubAddrInput] = useState("");
  const [hubFpInput, setHubFpInput] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showInfoPane, setShowInfoPane] = useState(false);
  const [showTopMenu, setShowTopMenu] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<CtxMenu>(null);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const v = parseInt(localStorage.getItem("roat_sidebar_width") || "340", 10);
      return Number.isFinite(v) ? Math.min(520, Math.max(72, v)) : 340;
    } catch { return 340; }
  });
  const sidebarWidthRef = useRef(sidebarWidth);

  const [replyMsg, setReplyMsg] = useState<Msg | null>(null);
  const [editMsg, setEditMsg] = useState<Msg | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [lightbox, setLightbox] = useState<{ src: string; name: string; size: number; conv: string; msgId: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiQuery, setEmojiQuery] = useState("");
  const [emojiCat, setEmojiCat] = useState("Smileys");
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [forwardSrc, setForwardSrc] = useState<{ conv: string; id: string } | null>(null);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [chatQuery, setChatQuery] = useState("");
  const [infoConv, setInfoConv] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const [leaveArmed, setLeaveArmed] = useState(false);
  const [profileUser, setProfileUser] = useState<string | null>(null);
  const [showRequests, setShowRequests] = useState(false);
  const [mentionToken, setMentionToken] = useState<string | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [addMembersSel, setAddMembersSel] = useState<string[]>([]);
  const [removeFor, setRemoveFor] = useState<string | null>(null);
  const [groupCardText, setGroupCardText] = useState("");
  const [appVersion, setAppVersion] = useState("");
  const [updInfo, setUpdInfo] = useState<{ tag: string; url: string } | null>(null);
  const [updChecking, setUpdChecking] = useState(false);
  const [updCurrent, setUpdCurrent] = useState(false);
  const [updError, setUpdError] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);
  const composerRef = useRef<HTMLInputElement>(null);
  const lastTypingRef = useRef(0);
  const msgScrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const prevConvRef = useRef("");
  const prevLastRef = useRef("");
  const readAttemptRef = useRef("");
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const notifEnabledRef = useRef(notifEnabled);
  notifEnabledRef.current = notifEnabled;
  const notifPreviewRef = useRef(notifPreview);
  notifPreviewRef.current = notifPreview;
  const focusedRef = useRef(true);
  const seenMsgIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const seededRef = useRef(false);
  const prevReqCountRef = useRef(0);
  const autoCheckedRef = useRef(false);
  const mentionCandidatesRef = useRef<{ userid: string; name: string }[]>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const fireNotify = useCallback(async (title: string, body: string) => {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } = await import("@tauri-apps/plugin-notification");
      let granted = await isPermissionGranted().catch(() => false);
      if (!granted) {
        granted = (await requestPermission().catch(() => "denied" as const)) === "granted";
      }
      if (granted) sendNotification({ title, body });
    } catch { /* desktop notifications unavailable in this environment */ }
  }, []);

  const runUpdateCheck = useCallback(async (manual: boolean) => {
    setUpdChecking(true);
    setUpdError("");
    try {
      const r = await call<{ tag: string; url: string; current?: string }>("check_updates");
      const latest = r.tag.replace(/^v/, "");
      const current = (r.current || appVersion || "0.1.0").replace(/^v/, "");
      if (isNewerVersion(latest, current)) {
        setUpdInfo({ tag: r.tag, url: r.url });
        setUpdCurrent(false);
        showToast(manual ? `Update available: ${r.tag}` : `Update available: ${r.tag} — see Settings > Updates`);
      } else {
        setUpdInfo(null);
        setUpdCurrent(true);
        if (manual) showToast("You're on the latest version");
      }
    } catch (e) {
      if (manual) setUpdError(`Could not check for updates: ${String(e)}`);
    } finally {
      setUpdChecking(false);
    }
  }, [appVersion, showToast]);

  const refresh = useCallback(async () => {
    try {
      const s = await call<Snapshot>("get_snapshot");
      // A successful snapshot means we are unlocked, even on older backends
      // whose snapshot payload omits the flag.
      setSnap({ ...s, unlocked: s.unlocked ?? true, has_saved: s.has_saved ?? true });
      setError("");
    } catch (e) {
      try {
        const st = await call<Snapshot>("get_status");
        setSnap(st);
      } catch { setError(String(e)); }
    }
  }, []);

  useEffect(() => {
    // Persistent login: if this device has a saved session, unlock silently.
    void (async () => {
      try {
        const st = await call<Snapshot>("get_status");
        if (!st.unlocked && st.auto_available) {
          try { await call("unlock_auto"); } catch { /* fall back to phrase unlock */ }
        }
      } catch { /* ignore */ }
      void refresh();
    })();
    let unlisten: (() => void) | undefined;
    listen("state-changed", () => { void refresh(); }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, [refresh]);

  useEffect(() => {
    if (modal === "settings" && snap) {
      setSettingsTab("general");
      setRelayText((snap.nodes ?? []).join(","));
      setHubText((snap.hubs ?? []).join(","));
      setNameDraft(snap.display_name ?? "");
    }
    if (modal === "info") {
      const g = snap?.groups?.find((x) => `group:${x.group_id}` === infoConv);
      setRenameDraft(g?.name ?? "");
      setLeaveArmed(false);
      setAddMembersSel([]);
      setRemoveFor(null);
      setGroupCardText("");
    }
  }, [modal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Client-side auto-lock: lock the UI after inactivity (Settings).
  useEffect(() => {
    if (!snap?.unlocked || snap.ui_locked || !snap.lock_enabled || !snap.lock_timeout_sec) return;
    const timeoutSec = snap.lock_timeout_sec;
    let timer: number | undefined;
    let lastReset = 0;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void call("lock_ui").catch(() => undefined).then(() => void refresh());
      }, timeoutSec * 1000);
    };
    const activity = () => {
      const now = Date.now();
      if (now - lastReset < 2000) return;
      lastReset = now;
      arm();
    };
    arm();
    window.addEventListener("mousemove", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("click", activity);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("click", activity);
    };
  }, [snap?.unlocked, snap?.ui_locked, snap?.lock_enabled, snap?.lock_timeout_sec, refresh]);

  // Appearance preferences (persisted locally in the webview).
  useEffect(() => {
    try {
      localStorage.setItem("roat_wallpaper", wallpaper ? "1" : "0");
      localStorage.setItem("roat_density", densityCompact ? "compact" : "comfortable");
      localStorage.setItem("roat_fontsize", fontSize);
      localStorage.setItem("roat_show_status", showStatus ? "1" : "0");
      localStorage.setItem("roat_chat_layout", chatLayout);
      localStorage.setItem("roat_notif", notifEnabled ? "1" : "0");
      localStorage.setItem("roat_notif_preview", notifPreview ? "1" : "0");
      localStorage.setItem("roat_auto_update", autoUpdate ? "1" : "0");
      localStorage.setItem("roat_theme", theme);
      document.documentElement.style.fontSize = fontSize;
    } catch { /* storage unavailable */ }
  }, [wallpaper, densityCompact, fontSize, showStatus, theme, chatLayout, notifEnabled, notifPreview, autoUpdate]);

  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setCtxMenu(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctxMenu]);

  useEffect(() => {
    if (editMsg) composerRef.current?.focus();
  }, [editMsg, replyMsg]);

  // App version (Settings > Updates / About) + one silent auto-check.
  useEffect(() => {
    call<string>("get_app_version").then((v) => setAppVersion(v)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!appVersion || autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    try {
      if (localStorage.getItem("roat_auto_update") !== "0") void runUpdateCheck(false);
    } catch { /* ignore */ }
  }, [appVersion, runUpdateCheck]);

  // Paste images anywhere while a chat is open (composer focus not required;
  // never hijack pastes into other text fields).
  useEffect(() => {
    if (!snap?.unlocked || snap.ui_locked) return;
    const onPaste = (e: ClipboardEvent) => {
      if (!selected) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA") && target !== composerRef.current) return;
      const files: File[] = [];
      const items = e.clipboardData?.items;
      if (items) { for (let i = 0; i < items.length; i++) { const it = items[i]; if (it.kind === "file") { const f = it.getAsFile(); if (f) files.push(f); } } }
      if (!files.length && e.clipboardData) { for (const f of Array.from(e.clipboardData.files)) files.push(f); }
      if (files.length) { e.preventDefault(); void addFiles(files); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [selected, snap?.unlocked, snap?.ui_locked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mark the open conversation read as new messages arrive in it (clears the
  // sidebar badge immediately and sends read receipts while you watch).
  useEffect(() => {
    if (!selected || !snap?.unlocked) return;
    const hist = snap.history?.[selected] ?? [];
    const unread = hist.filter((m) => m.dir === "in" && !m.read);
    if (!unread.length) return;
    const sig = `${selected}:${unread[unread.length - 1].id}`;
    if (readAttemptRef.current === sig) return;
    readAttemptRef.current = sig;
    void call("read_conversation", { conv: selected })
      .then(() => refresh())
      .catch(() => { readAttemptRef.current = ""; });
  }, [selected, snap, refresh]);

  // Stick to the bottom: on chat switch, when the user is already near the
  // bottom, and always right after sending a message.
  useEffect(() => {
    const el = msgScrollRef.current;
    if (!el) return;
    const hist = snap?.history?.[selected] ?? [];
    const last = hist[hist.length - 1];
    const convChanged = prevConvRef.current !== selected;
    const newMsg = !!last && last.id !== prevLastRef.current;
    prevConvRef.current = selected;
    if (last) prevLastRef.current = last.id;
    if (convChanged) {
      stickRef.current = true;
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
      return;
    }
    if (newMsg && (stickRef.current || last?.dir === "out")) {
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }
  }, [selected, snap]);

  // Desktop notifications for incoming messages / friend requests, skipped
  // for the chat you're currently viewing with the window focused.
  useEffect(() => {
    const onFocus = () => { focusedRef.current = true; };
    const onBlur = () => { focusedRef.current = false; };
    const onVis = () => { focusedRef.current = document.visibilityState === "visible"; };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    const hist = snap?.history ?? {};
    const seedNow = () => {
      const map = new Map<string, Set<string>>();
      for (const [conv, msgs] of Object.entries(hist)) {
        map.set(conv, new Set(msgs.filter((m) => m.dir === "in").map((m) => m.id)));
      }
      seenMsgIdsRef.current = map;
      prevReqCountRef.current = (snap?.friend_requests ?? []).length;
    };
    if (!snap || !snap.unlocked) return;
    if (!seededRef.current) {
      seededRef.current = true;
      seedNow();
      return;
    }
    const fresh: { conv: string; m: Msg }[] = [];
    for (const [conv, msgs] of Object.entries(hist)) {
      const seen = seenMsgIdsRef.current.get(conv) ?? new Set<string>();
      const next = new Set(seen);
      for (const m of msgs) {
        if (m.dir !== "in") continue;
        if (!seen.has(m.id)) fresh.push({ conv, m });
        next.add(m.id);
      }
      seenMsgIdsRef.current.set(conv, next);
    }
    const reqCount = (snap.friend_requests ?? []).length;
    const newRequest = reqCount > prevReqCountRef.current;
    prevReqCountRef.current = reqCount;
    if (!notifEnabledRef.current) return;
    if (newRequest) void fireNotify("Friend request", "Someone sent you a friend request");
    const notifyNow = fresh.filter(({ conv }) => !(conv === selectedRef.current && focusedRef.current));
    if (notifyNow.length === 1) {
      const { conv, m } = notifyNow[0];
      const title = conv.startsWith("group:")
        ? (snap.groups ?? []).find((g) => `group:${g.group_id}` === conv)?.name ?? "Group"
        : (snap.contacts ?? []).find((c) => c.userid === conv)?.name || shortId(conv);
      const preview = notifPreviewRef.current
        ? (m.file ? `Sent a file: ${m.file.name}` : m.body.slice(0, 120) || "New message")
        : "New message";
      const mentioned = (m.mentions ?? []).includes(snap.userid ?? "");
      void fireNotify(title, mentioned ? `Mentioned you: ${preview}` : preview);
    } else if (notifyNow.length > 1) {
      void fireNotify("roat", `${notifyNow.length} new messages`);
    }
  }, [snap, fireNotify]);

  async function act(fn: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      if (okMsg) showToast(okMsg);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function generatePhrase() {
    await act(async () => {
      const p = await call<string>("generate_recovery_phrase");
      setPhrase(p);
      setSavedPhrase(false);
      setStep(1);
    });
  }

  async function createFromPhrase(phraseText: string) {
    await act(async () => {
      await call("create_identity", { phrase: phraseText, displayName });
      setPhrase("");
      setRestorePhrase("");
      setWizardRestore(false);
      setStep(0);
    }, "Identity created");
  }

  async function unlock() {
    await act(async () => { await call("unlock", { phrase: unlockPhrase }); setUnlockPhrase(""); }, "Unlocked");
  }

  async function openConv(conv: string) {
    setSelected(conv);
    setInfoConv(conv);
    setReplyMsg(null); setEditMsg(null); setPendingFiles([]); setReactFor(null);
    setChatQuery(""); setShowChatSearch(false); setShowEmoji(false); setMentionToken(null);
    try { await call("read_conversation", { conv }); await refresh(); } catch { /* ignore */ }
  }

  function onComposerChange(v: string) {
    setComposer(v);
    if (v.length > 0 && selected && !selected.startsWith("group:")) {
      const now = Date.now();
      if (now - lastTypingRef.current > 3000) {
        lastTypingRef.current = now;
        void call("send_typing", { toUserid: selected }).catch(() => undefined);
      }
    }
  }

  function currentMention(text: string, cursor: number): { start: number; token: string } | null {
    const upto = text.slice(0, cursor);
    const m = upto.match(/(^|\s)@([^\s@]*)$/);
    if (!m || m.index === undefined) return null;
    return { start: m.index + m[1].length, token: m[2] };
  }

  function syncMention(text: string, cursor: number) {
    const cur = currentMention(text, cursor);
    if (cur) { setMentionToken(cur.token); setMentionIdx(0); } else setMentionToken(null);
  }

  function acceptMention(cand: { userid: string; name: string }) {
    const input = composerRef.current;
    const cursor = input?.selectionStart ?? composer.length;
    const cur = currentMention(composer, cursor);
    if (!cur) return;
    const insert = `@${cand.name} `;
    const next = composer.slice(0, cur.start) + insert + composer.slice(cursor);
    setComposer(next);
    setMentionToken(null);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(cur.start + insert.length, cur.start + insert.length); });
  }

  function insertEmoji(em: string) {
    const input = composerRef.current;
    if (input) {
      const start = input.selectionStart ?? composer.length;
      const end = input.selectionEnd ?? composer.length;
      const next = composer.slice(0, start) + em + composer.slice(end);
      setComposer(next);
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(start + em.length, start + em.length);
      });
    } else {
      setComposer((v) => v + em);
    }
  }

  function beginSidebarDrag(e: ReactPointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidthRef.current;
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(520, Math.max(72, startW + (ev.clientX - startX)));
      sidebarWidthRef.current = next;
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      try { localStorage.setItem("roat_sidebar_width", String(sidebarWidthRef.current)); } catch { /* ignore */ }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function send() {
    const body = composer.trim();
    if (!selected || (!body && pendingFiles.length === 0)) return;
    const mentions = mentionCandidatesRef.current.filter((c) => body.includes(`@${c.name}`)).map((c) => c.userid);
    stickRef.current = true;
    setMentionToken(null);
    setComposer("");
    const files = pendingFiles;
    setPendingFiles([]);
    await act(async () => {
      if (editMsg) {
        await call("send_edit", { conv: selected, targetId: editMsg.id, body, mentions });
        setEditMsg(null);
        return;
      }
      if (files.length === 0) {
        const args = {
          body,
          replyToId: replyMsg?.id ?? null,
          fileName: null,
          fileMime: null,
          fileDataB64: null,
          mentions,
        };
        if (selected.startsWith("group:")) {
          await call("send_group", { groupId: selected.slice(6), ...args });
        } else {
          await call("send_dm", { toUserid: selected, ...args });
        }
      } else {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const args = {
            body: i === 0 ? body : "",
            replyToId: i === 0 ? (replyMsg?.id ?? null) : null,
            fileName: f.name,
            fileMime: f.mime,
            fileDataB64: f.data_b64,
            mentions: i === 0 ? mentions : [],
          };
          if (selected.startsWith("group:")) {
            await call("send_group", { groupId: selected.slice(6), ...args });
          } else {
            await call("send_dm", { toUserid: selected, ...args });
          }
          setReplyMsg(null);
        }
      }
    });
  }

  function blobToB64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      // Convert standard base64 to base64url (no pad) so strict decoders accept it.
      r.onload = () => resolve((String(r.result ?? "").split(",")[1] ?? "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  async function processFile(file: File): Promise<PendingFile | null> {
    const tooLarge = () => { showToast(`"${file.name}" is too large (max ${fmtBytes(MAX_FILE)} after compression)`); return null; };
    if (file.type.startsWith("image/") && file.type !== "image/gif" && file.size > MAX_FILE) {
      try {
        const bitmap = await createImageBitmap(file);
        for (const [maxDim, quality] of [[1600, 0.82], [1200, 0.65], [1000, 0.5], [800, 0.42]] as const) {
          const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) break;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
          if (blob && blob.size <= MAX_FILE) {
            return { name: file.name.replace(/\.[^.]+$/, "") + ".jpg", mime: "image/jpeg", size: blob.size, data_b64: await blobToB64(blob) };
          }
        }
        return tooLarge();
      } catch {
        return tooLarge();
      }
    }
    if (file.size > MAX_FILE) return tooLarge();
    return { name: file.name, mime: file.type || "application/octet-stream", size: file.size, data_b64: await blobToB64(file) };
  }

  async function addFiles(list: FileList | File[] | null) {
    if (!list || list.length === 0) return;
    const ready: PendingFile[] = [];
    for (const f of Array.from(list as ArrayLike<File>)) {
      const pf = await processFile(f);
      if (pf) ready.push(pf);
    }
    if (ready.length) setPendingFiles((v) => [...v, ...ready].slice(0, 10));
  }

  async function toggleReaction(conv: string, m: Msg, emoji: string) {
    const own = snap?.userid ? m.reactions?.[snap.userid] : undefined;
    const next = own === emoji ? "" : emoji;
    setReactFor(null);
    await act(async () => { await call("send_reaction", { conv, targetId: m.id, emoji: next }); });
  }

  const resetButton = (
    <button
      className="btn-ghost justify-center !text-[#ff8a7a]"
      onClick={() => {
        if (!resetArmed) { setResetArmed(true); showToast("Tap Forget again to remove this account from this device"); return; }
        void act(async () => { await call("forget_account"); setResetArmed(false); setSelected(""); });
      }}
    >
      {resetArmed ? "Tap again to forget this account on this device" : "Forget account"}
    </button>
  );

  const toastEl = toast ? <div className="toast">{toast}</div> : null;
  const errEl = error ? (
    <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[70] bg-[#402020] text-[#ffb4a8] rounded-md px-4 py-2.5 text-sm font-semibold shadow-xl cursor-pointer max-w-[85vw]" onClick={() => setError("")}>
      {error}
    </div>
  ) : null;

  if (!snap) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex flex-col items-center justify-center gap-8 ${theme === "light" ? "theme-light" : ""}`}>
        <Rings />
        <p className="text-[#8a8a8a] text-sm font-medium">Loading roat...</p>
      </div>
    );
  }

  // ---------- onboarding ----------
  if (!snap.unlocked && !snap.has_saved) {
    const words = phrase.split(/\s+/).filter(Boolean);
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${theme === "light" ? "theme-light" : ""}`}>
        <div className="absolute inset-0 flex items-center justify-center opacity-70 pointer-events-none"><Rings /></div>
        <div className="relative w-[480px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_24px_70px_rgba(0,0,0,0.55)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up max-h-[92vh] overflow-y-auto">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-bold text-[28px] leading-none m-0">roat</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Decentralized messenger. No accounts, no central server.</p>
            </div>
          </div>
          {step === 0 && wizardRestore && (
            <>
              <h2 className="font-display font-bold text-[22px] m-0">Restore your identity</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste the 24-word recovery phrase you saved when you created this identity. It becomes the key to your identity from now on.</p>
              <textarea className="field font-mono !text-sm" rows={4} placeholder="word1 word2 word3 ..." value={restorePhrase} onChange={(e) => setRestorePhrase(e.target.value)} autoFocus />
              <input className="field" placeholder="Display name (optional)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => { setWizardRestore(false); setRestorePhrase(""); }}>Back</button>
                <button className="btn-primary flex-1" disabled={busy || !restorePhrase.trim()} onClick={() => void createFromPhrase(restorePhrase)}>
                  {busy ? "Restoring..." : "Restore identity"}
                </button>
              </div>
            </>
          )}
          {step === 0 && !wizardRestore && (
            <>
              <div className="flex flex-col gap-4 py-2">
                <div className="flex gap-4 items-start">
                  <span className="text-[#d4d4d4] mt-0.5"><FiShield size={22} /></span>
                  <p className="m-0"><strong className="block text-[15px]">End-to-end encrypted</strong><span className="text-[#8a8a8a] text-sm">Messages sealed with xsro on your device. Relays only carry opaque envelopes in mailboxes.</span></p>
                </div>
                <div className="flex gap-4 items-start">
                  <span className="text-[#d4d4d4] mt-0.5"><FiLock size={22} /></span>
                  <p className="m-0"><strong className="block text-[15px]">You are the account</strong><span className="text-[#8a8a8a] text-sm">Your identity is a keypair generated here. A recovery phrase restores it on any device.</span></p>
                </div>
              </div>
              <input className="field" placeholder="Display name (optional)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <button className="btn-primary w-full" style={{ padding: "13px 18px", fontSize: 16 }} disabled={busy} onClick={() => void generatePhrase()}>
                {busy ? "Generating..." : "Create my identity"}
              </button>
              <p className="text-[#6b6b6b] text-xs text-center m-0">A 24-word recovery phrase will be generated for you automatically. It is the only key to your identity.</p>
              <button className="btn-ghost justify-center" onClick={() => setWizardRestore(true)}>I already have a recovery phrase</button>
            </>
          )}
          {step === 1 && (
            <>
              <h2 className="font-display font-bold text-[22px] m-0">Your recovery phrase</h2>
              <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Generated just now on this device. Write these 24 words in order, somewhere safe offline. Anyone with them can restore your identity.</p>
              <div className="grid grid-cols-3 gap-2">
                {words.map((w, i) => (
                  <span key={i} className="bg-[#262626] rounded px-3 py-2 text-[14px] font-semibold">
                    <em className="not-italic text-[#d4d4d4] text-xs font-bold mr-2">{i + 1}</em>{w}
                  </span>
                ))}
              </div>
              <button className="btn self-start" onClick={() => { void navigator.clipboard.writeText(phrase); showToast("Recovery phrase copied"); }}>
                <FiCopy size={15} /> Copy phrase
              </button>
              <label className="flex gap-2.5 items-center text-sm cursor-pointer select-none">
                <input type="checkbox" checked={savedPhrase} onChange={(e) => setSavedPhrase(e.target.checked)} className="w-4 h-4 accent-neutral-300" />
                I saved my recovery phrase
              </label>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={() => { setStep(0); setPhrase(""); setWizardRestore(false); }}>Back</button>
                <button className="btn-primary flex-1" disabled={busy || !savedPhrase} onClick={() => void createFromPhrase(phrase)}>{busy ? "Creating..." : "Finish setup"}</button>
              </div>
            </>
          )}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- unlock ----------
  if (!snap.unlocked) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${theme === "light" ? "theme-light" : ""}`}>
        <div className="absolute inset-0 flex items-center justify-center opacity-70 pointer-events-none"><Rings /></div>
        <div className="relative w-[430px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_24px_70px_rgba(0,0,0,0.55)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-bold text-[24px] leading-none m-0">Welcome back</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Unlock your messenger.</p>
            </div>
          </div>
          <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste your 24-word recovery phrase to unlock. It is the only key roat has: whoever holds it holds this identity.</p>
          <textarea className="field font-mono !text-sm" rows={3} placeholder="word1 word2 word3 ..." value={unlockPhrase} autoFocus
            onChange={(e) => setUnlockPhrase(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void unlock(); }} />
          <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} disabled={busy || !unlockPhrase.trim()} onClick={() => void unlock()}>Unlock</button>
          {resetButton}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- PIN lock screen ----------
  if (snap.unlocked && snap.ui_locked) {
    return (
      <div className={`h-screen w-screen bg-[#111111] flex items-center justify-center relative overflow-hidden p-4 ${theme === "light" ? "theme-light" : ""}`}>
        <div className="absolute inset-0 flex items-center justify-center opacity-70 pointer-events-none"><Rings /></div>
        <div className="relative w-[430px] max-w-[94vw] rounded-md bg-[#1a1a1a] p-8 shadow-[0_24px_70px_rgba(0,0,0,0.55)] ring-1 ring-white/[0.06] flex flex-col gap-4 fade-up">
          <div className="flex items-center gap-4">
            <img src="/logo.png" alt="roat logo" className="w-12 h-12 rounded-md shadow-lg select-none" />
            <div>
              <h1 className="font-display font-bold text-[24px] leading-none m-0">roat is locked</h1>
              <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">Enter your PIN to continue.</p>
            </div>
            <span className="text-[#8a8a8a] ml-auto"><FiLock size={22} /></span>
          </div>
          <input className="field" type="password" placeholder="PIN" value={lockPinInput} autoFocus
            onChange={(e) => setLockPinInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && lockPinInput) void act(async () => { await call("unlock_pin", { pin: lockPinInput }); setLockPinInput(""); }); }} />
          <button className="btn-primary w-full" style={{ padding: "12px 18px", fontSize: 16 }} disabled={busy || !lockPinInput}
            onClick={() => void act(async () => { await call("unlock_pin", { pin: lockPinInput }); setLockPinInput(""); })}>Unlock</button>
          <p className="text-[#737373] text-xs text-center m-0 leading-relaxed">Forgot your PIN? Forget account deletes this device copy only. Your recovery phrase can restore the identity anywhere.</p>
          {resetButton}
        </div>
        {errEl}{toastEl}
      </div>
    );
  }

  // ---------- main ----------
  const contacts = snap.contacts ?? [];
  const groups = snap.groups ?? [];
  const pinnedSet = new Set(snap.pinned ?? []);
  const archivedSet = new Set(snap.archived ?? []);
  const nameOf = (userid?: string) => {
    if (!userid) return "";
    if (userid === snap.userid) return snap.display_name || "You";
    return contacts.find((c) => c.userid === userid)?.name || shortId(userid);
  };
  const unreadOf = (conv: string) => (snap.history?.[conv] ?? []).filter((m) => m.dir === "in" && !m.read).length;

  const entries: Entry[] = [
    ...contacts.map((c) => {
      const conv = c.userid;
      const hist = snap.history?.[conv] ?? [];
      return { conv, title: c.name || shortId(c.userid), avatarId: c.userid, isGroup: false, contact: c, relayState: c.relay_state, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv), pinned: pinnedSet.has(conv), archived: archivedSet.has(conv) };
    }),
    ...groups.map((g) => {
      const conv = `group:${g.group_id}`;
      const hist = snap.history?.[conv] ?? [];
      return { conv, title: g.name, avatarId: g.group_id, isGroup: true, group: g, relayState: g.relay_state, last: hist[hist.length - 1], unread: conv === selected ? 0 : unreadOf(conv), pinned: pinnedSet.has(conv), archived: archivedSet.has(conv) };
    }),
  ];
  const q = query.trim().toLowerCase();
  const matchesQ = (e: Entry) => !q || e.title.toLowerCase().includes(q) || e.conv.toLowerCase().includes(q);
  const sortEntries = (list: Entry[]) => list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.last?.ts ?? 0) - (a.last?.ts ?? 0);
  });
  const mainEntries = sortEntries(entries.filter((e) => !e.archived && matchesQ(e)));
  const archivedEntries = sortEntries(entries.filter((e) => e.archived && matchesQ(e)));
  const sidebarCollapsed = sidebarWidth < 120;
  const nodeCount = snap.nodes?.length ?? 0;

  const selGroup = selected.startsWith("group:") ? groups.find((g) => g.group_id === selected.slice(6)) : undefined;
  const selContact = contacts.find((c) => c.userid === selected);
  const selRelayState = selGroup ? selGroup.relay_state : selContact?.relay_state;
  const selTitle = selGroup ? selGroup.name : selContact ? (selContact.name || shortId(selContact.userid)) : "";
  const allHistory = selected ? (snap.history?.[selected] ?? []) : [];
  const chatQ = chatQuery.trim().toLowerCase();
  const history = chatQ ? allHistory.filter((m) => m.body.toLowerCase().includes(chatQ) || m.file?.name.toLowerCase().includes(chatQ)) : allHistory;
  const typingActive = !selected.startsWith("group:") && (snap.typing ?? []).includes(selected);
  const mentionCandidates = selGroup
    ? selGroup.members.filter((u) => u !== snap.userid).map((u) => ({ userid: u, name: nameOf(u) }))
    : selContact
      ? [{ userid: selContact.userid, name: selContact.name || shortId(selContact.userid) }]
      : [];
  mentionCandidatesRef.current = mentionCandidates;
  const mentionFiltered = mentionToken === null ? [] : mentionCandidates.filter((c) => c.name.toLowerCase().includes(mentionToken.toLowerCase()) || c.userid.toLowerCase().includes(mentionToken.toLowerCase()));

  function previewOf(e: Entry): string {
    const m = e.last;
    if (!m) return e.contact?.pending ? "Friend request sent" : e.isGroup ? `${e.group?.members.length ?? 0} members` : shortId(e.conv);
    if (m.deleted) return "This message was deleted";
    let body = m.body;
    if (!body && m.file) body = m.file.name;
    const prefix = m.dir === "out" ? "You: " : e.isGroup && m.from_userid ? `${nameOf(m.from_userid).split(" ")[0]}: ` : "";
    return prefix + body;
  }

  function renderEntry(e: Entry) {
    const active = selected === e.conv;
    if (sidebarCollapsed) {
      return (
        <div
          key={e.conv}
          title={e.title}
          onClick={() => void openConv(e.conv)}
          onContextMenu={(ev) => { ev.preventDefault(); setCtxMenu({ x: ev.clientX, y: ev.clientY, kind: "chat", conv: e.conv }); }}
          className="relative mx-auto my-1 cursor-pointer w-fit"
        >
          <Avatar name={e.title} userid={e.avatarId} size={44} />
          {e.relayState === "err" && <span className="absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-[4px] bg-[#ff8a7a] ring-2 ring-[#1a1a1a]" title="Relay node unreachable — chat frozen until it returns" />}
          {e.unread > 0 && <span className="absolute -bottom-0.5 -right-0.5 min-w-5 h-5 px-1 rounded bg-[#e5e5e5] text-black text-[11px] font-bold flex items-center justify-center ring-2 ring-[#1a1a1a]">{e.unread}</span>}
          {e.pinned && <span className="absolute -top-1 -right-1 text-[#d4d4d4]"><FiPinFill size={12} /></span>}
        </div>
      );
    }
    return (
      <div
        key={e.conv}
        onClick={() => void openConv(e.conv)}
        onContextMenu={(ev) => { ev.preventDefault(); setCtxMenu({ x: ev.clientX, y: ev.clientY, kind: "chat", conv: e.conv }); }}
        className={`group/item chat-list-item relative flex items-center gap-3 px-3 py-2.5 rounded-md cursor-pointer transition-colors ${active ? "bg-[#3d3d3d]" : "hover:bg-[#222222]"} ${e.relayState === "err" ? "opacity-60" : ""}`}
      >
        <Avatar name={e.title} userid={e.avatarId} size={46} />
        <div className="flex flex-col min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <strong className="text-[15px] font-semibold truncate flex-1">{e.title}</strong>
            {e.relayState === "err" && <span className="w-2.5 h-2.5 rounded-[3px] bg-[#ff8a7a] shrink-0" title="Relay node unreachable — chat frozen until it returns" />}
            {e.relayState === "unknown" && <span className="w-2.5 h-2.5 rounded-[3px] bg-[#8a8a8a]/40 shrink-0" title="Relay node not checked yet" />}
            {e.pinned && <span className="text-[#d4d4d4] shrink-0"><FiPinFill size={13} /></span>}
          </span>
          <span className={`text-[13px] truncate ${e.unread > 0 && !active ? "text-white font-medium" : "text-[#8a8a8a]"}`}>{previewOf(e)}</span>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[11px] text-[#8a8a8a]">{e.last ? fmtListTime(e.last.ts) : ""}</span>
          {e.unread > 0 && <span className="min-w-5 h-5 px-1.5 rounded bg-[#e5e5e5] text-black text-[11px] font-bold flex items-center justify-center">{e.unread}</span>}
        </div>
        <div className="absolute right-2 top-1/2 -translate-y-1/2 hidden group-hover/item:flex gap-1 bg-[#262626] rounded-md p-0.5 shadow-lg">
          <button className="icon-btn !w-7 !h-7" title={e.pinned ? "Unpin" : "Pin"} onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("set_pinned", { conv: e.conv, pinned: !e.pinned }); }); }}>
            {e.pinned ? <FiPinFill size={14} /> : <FiPin size={14} />}
          </button>
          <button className="icon-btn !w-7 !h-7" title={e.archived ? "Unarchive" : "Archive"} onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("set_archived", { conv: e.conv, archived: !e.archived }); if (e.archived) setShowArchived(true); }); }}>
            <FiArchive size={14} />
          </button>
        </div>
      </div>
    );
  }

  function reactionChips(conv: string, m: Msg, below = false) {
    const byEmoji = new Map<string, number>();
    for (const em of Object.values(m.reactions ?? {})) byEmoji.set(em, (byEmoji.get(em) ?? 0) + 1);
    if (byEmoji.size === 0) return null;
    return (
      <div className={below ? "flex gap-1 mt-1.5" : "absolute -bottom-2.5 right-2 flex gap-1 z-10"}>
        {[...byEmoji.entries()].map(([em, count]) => (
          <button
            key={em}
            onClick={() => void toggleReaction(conv, m, em)}
            className="bg-[#262626] ring-1 ring-white/10 rounded px-1.5 py-0.5 text-xs shadow flex items-center gap-1 hover:bg-[#2f3f52]"
          >
            <span>{em}</span><span className="font-bold text-[#d4d4d4]">{count}</span>
          </button>
        ))}
      </div>
    );
  }

  function renderBody(m: Msg) {
    const names = [...new Set((m.mentions ?? []).map((u) => nameOf(u)).filter(Boolean))];
    if (!names.length) return m.body;
    const re = new RegExp(`(@(?:${names.map(escapeRe).join("|")}))`, "g");
    return m.body.split(re).map((p, i) => (names.some((n) => p === "@" + n)
      ? (<span key={i} className="mention">{p}</span>)
      : (<span key={i}>{p}</span>)));
  }

  function renderMsg(conv: string, m: Msg, grouped = false) {
    const own = m.dir === "out";
    if (m.deleted) {
      if (chatLayout === "oneway") {
        return (<div className="px-2 py-0.5"><p className="m-0 text-sm italic text-[#8a8a8a]">This message was deleted</p></div>);
      }
      return (
        <div className={`max-w-[68%] px-3.5 py-2 rounded-md ${own ? "self-end bg-[#3d3d3d]/60 rounded-br-md" : "self-start bg-[#262626] rounded-bl-md"}`}>
          <p className="m-0 text-sm italic text-[#8a8a8a]">This message was deleted</p>
        </div>
      );
    }
    const hoverBar = (side: string) => (
      <div className={`absolute -top-3.5 ${side} hidden group-hover/msg:flex items-center gap-0.5 bg-[#262626] rounded-md px-1.5 py-1 shadow-xl z-20`}>
        <button className="icon-btn !w-7 !h-7" title="React" onClick={() => setReactFor(reactFor === m.id ? null : m.id)}><FiSmile size={15} /></button>
        <button className="icon-btn !w-7 !h-7" title="Reply" onClick={() => { setReplyMsg(m); setEditMsg(null); composerRef.current?.focus(); }}><FiCornerUpLeft size={15} /></button>
        <button className="icon-btn !w-7 !h-7" title="Forward" onClick={() => { setForwardSrc({ conv, id: m.id }); setModal("forward"); }}><FiShare2 size={15} /></button>
        <button className="icon-btn !w-7 !h-7" title="Copy" onClick={() => { void navigator.clipboard.writeText(m.body); showToast("Copied"); }}><FiCopy size={15} /></button>
        {own && !m.file && <button className="icon-btn !w-7 !h-7" title="Edit" onClick={() => { setEditMsg(m); setReplyMsg(null); setComposer(m.body); }}><FiEdit2 size={15} /></button>}
        {own && <button className="icon-btn !w-7 !h-7 hover:!text-red-300" title="Delete" onClick={() => void act(async () => { await call("send_delete_msg", { conv, targetId: m.id }); }, "Message deleted")}><FiTrash2 size={15} /></button>}
      </div>
    );
    const reactPop = (side: string) => (reactFor === m.id ? (
      <div className={`absolute -top-11 ${side} flex flex-wrap max-w-[260px] gap-1 bg-[#262626] rounded-md px-2 py-1.5 shadow-2xl z-30`}>
        {REACTIONS.map((em) => (
          <button key={em} className="text-xl hover:scale-125 transition-transform px-0.5" onClick={() => void toggleReaction(conv, m, em)}>{em}</button>
        ))}
      </div>
    ) : null);
    const fwdLabel = m.forward_from ? <span className="block text-xs font-semibold text-[#d4d4d4] mb-0.5">Forwarded from {nameOf(m.forward_from)}</span> : null;
    const replyQuote = m.reply_body ? (
      <div className="border-l-2 border-[#d4d4d4] pl-2 mb-1.5 opacity-90">
        <span className="block text-xs font-bold text-[#d4d4d4]">{nameOf(m.reply_from)}</span>
        <span className="block text-[13px] text-[#a3a3a3] truncate">{m.reply_body}</span>
      </div>
    ) : null;
    const fileBlock = m.file ? (
      <div className="mb-1.5">
        {m.file.mime.startsWith("image/") ? (
          <img src={`data:${m.file.mime};base64,${m.file.data_b64}`} alt={m.file.name} className="rounded-md max-w-full max-h-80 object-contain cursor-pointer" onClick={() => setLightbox({ src: `data:${m.file!.mime};base64,${m.file!.data_b64}`, name: m.file!.name, size: m.file!.size, conv, msgId: m.id })} />
        ) : (
          <button className="flex items-center gap-3 w-full text-left bg-white/[0.07] hover:bg-white/[0.12] rounded-md px-3 py-2.5 transition-colors" onClick={() => void act(async () => { await call("download_attachment", { conv, msgId: m.id }); }, "Saved to Downloads")}>
            <span className="w-10 h-10 rounded-md bg-[#e5e5e5] flex items-center justify-center shrink-0"><FiFileText size={18} /></span>
            <span className="flex flex-col min-w-0 flex-1">
              <strong className="text-sm truncate">{m.file.name}</strong>
              <span className="text-xs text-[#a3a3a3]">{fmtBytes(m.file.size)}</span>
            </span>
            <FiDownload size={17} className="text-[#d4d4d4] shrink-0" />
          </button>
        )}
      </div>
    ) : null;
    const bodyP = m.body ? <p className="m-0 text-[15px] leading-relaxed whitespace-pre-wrap break-words">{renderBody(m)}</p> : null;
    const ticks = own && showStatus ? (m.read ? <span className="text-[#3dd68c] font-bold tracking-[-3px]">✓✓</span> : m.delivered ? <span className="font-bold tracking-[-3px]">✓✓</span> : m.sent ? <span className="font-bold">✓</span> : <span>Queued</span>) : null;
    if (chatLayout === "oneway") {
      const senderId = own ? (snap?.userid ?? "") : (m.from_userid ?? "");
      return (
        <div className={`group/msg relative flex gap-3 w-full px-2 rounded-md hover:bg-white/[0.03] ${grouped ? "py-0.5" : "pt-2 pb-0.5 mt-1.5"}`} onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: "msg", conv, msg: m }); }}>
          {grouped ? <span className="w-10 shrink-0" /> : <Avatar name={nameOf(senderId)} userid={senderId} size={40} />}
          <div className="min-w-0 flex-1">
            {!grouped && (
              <span className="flex items-baseline flex-wrap gap-x-2">
                <strong className="text-[15px] font-semibold">{own ? (snap?.display_name || "You") : nameOf(m.from_userid)}</strong>
                <span className="text-[11px] text-[#8a8a8a]">{fmtTime(m.ts)}</span>
                {m.edited && <span className="text-[11px] text-[#8a8a8a]">edited</span>}
              </span>
            )}
            {fwdLabel}
            {replyQuote}
            {m.file && <div className="max-w-[560px]">{fileBlock}</div>}
            {bodyP}
            {ticks && <span className="inline-flex items-center gap-1 text-[11px] text-[#8a8a8a] mt-0.5">{ticks}</span>}
            {reactionChips(conv, m, true)}
          </div>
          {hoverBar("right-2")}
          {reactPop("right-0")}
        </div>
      );
    }
    return (
      <div className={`group/msg relative max-w-[68%] ${own ? "self-end" : "self-start"}`} onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: "msg", conv, msg: m }); }}>
        <div className={`px-3.5 py-2 bubble-pad shadow-sm ${own ? "bg-[#3d3d3d] rounded-md rounded-br-md" : "bg-[#262626] rounded-md rounded-bl-md"}`}>
          {fwdLabel}
          {replyQuote}
          {selGroup && !own && <span className="block text-xs font-bold text-[#d4d4d4] mb-0.5">{nameOf(m.from_userid)}</span>}
          {fileBlock}
          {bodyP}
          <span className={`flex items-center justify-end gap-1 text-[11px] mt-1 ${own ? "text-white/60" : "text-[#8a8a8a]"}`}>
            {m.edited && <span>edited</span>}
            <span>{fmtTime(m.ts)}</span>
            {ticks}
          </span>
          {reactionChips(conv, m)}
        </div>
        {hoverBar(own ? "right-2" : "left-2")}
        {reactPop(own ? "right-0" : "left-0")}
      </div>
    );
  }

  const ctxEntry = entries.find((e) => e.conv === ctxMenu?.conv);
  const infoGroup = infoConv.startsWith("group:") ? groups.find((g) => g.group_id === infoConv.slice(6)) : undefined;
  const infoContact = contacts.find((c) => c.userid === infoConv);
  const memberCandidates = infoGroup ? contacts.filter((c) => !infoGroup.members.includes(c.userid)) : [];
  const profileContact = profileUser ? contacts.find((c) => c.userid === profileUser) : undefined;
  const profileReq = profileUser ? (snap.friend_requests ?? []).find((r) => r.userid === profileUser) : undefined;
  const profileDetail = profileUser ? groups.flatMap((g) => g.members_detail ?? []).find((m) => m.userid === profileUser) : undefined;
  const profileGroups = profileUser ? groups.filter((g) => g.members.includes(profileUser)) : [];
  const profileName = profileUser ? (profileContact?.name || profileReq?.name || nameOf(profileUser)) : "";
  const profileRecipKey = profileContact?.recipient_key_id ?? profileReq?.recipient_key_id ?? profileDetail?.recipient_key_id;
  const profileSenderKey = profileContact?.sender_key_id ?? profileReq?.sender_key_id ?? profileDetail?.sender_key_id;

  return (
    <div className={`h-screen w-screen bg-[#1a1a1a] flex overflow-hidden ${densityCompact ? "compact-ui" : ""} ${theme === "light" ? "theme-light" : ""}`}
      onDragEnter={(e) => { e.preventDefault(); dragCounter.current++; setDragOver(true); }}
      onDragLeave={() => { dragCounter.current = Math.max(0, dragCounter.current - 1); if (dragCounter.current === 0) setDragOver(false); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); dragCounter.current = 0; setDragOver(false); void addFiles(e.dataTransfer.files); }}
    >
      <aside style={{ width: sidebarWidth }} className="shrink-0 bg-[#1a1a1a] flex flex-col min-h-0 relative">
        <div title="Drag to resize sidebar (double-click to reset)" onPointerDown={beginSidebarDrag} onDoubleClick={() => { setSidebarWidth(340); sidebarWidthRef.current = 340; try { localStorage.setItem("roat_sidebar_width", "340"); } catch {} }} className="absolute right-0 top-0 h-full w-[7px] cursor-col-resize z-30 hover:bg-white/10 active:bg-white/20" />
        {sidebarCollapsed ? (
          <div className="flex flex-col items-center gap-1.5 px-2 pt-3">
            <img src="/logo.png" alt="roat logo" title="roat" className="w-10 h-10 rounded-md select-none mb-1" />
            <button className="icon-btn" title="Add person" onClick={() => setModal("add")}><FiUserPlus size={18} /></button>
            <button className="icon-btn" title="Create group" onClick={() => setModal("group")}><FiUsers size={17} /></button>
            <button className="icon-btn" title="Refresh mailbox" onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={16} /></button>
            <button className="icon-btn" title="Settings" onClick={() => setModal("settings")}><FiSettings size={19} /></button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 px-3.5 pt-3">
            <img src="/logo.png" alt="roat logo" className="w-9 h-9 rounded-md select-none shrink-0" />
            {sidebarWidth < 240 ? (
              <>
                <span className="font-display font-bold text-[19px] flex-1 min-w-0 truncate">roat</span>
                <div className="relative shrink-0">
                  <button className="icon-btn" title="More actions" onClick={() => setShowTopMenu((v) => !v)}><FiMoreHorizontal size={18} /></button>
                  {showTopMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowTopMenu(false)} />
                      <div className="absolute right-0 top-11 z-40 w-48 bg-[#242424] rounded-md shadow-2xl ring-1 ring-white/10 p-1.5 flex flex-col">
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); setModal("add"); }}><FiUserPlus size={15} /> Add person</button>
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); setModal("group"); }}><FiUsers size={15} /> Create group</button>
                        <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setShowTopMenu(false); void act(async () => { await call("poll_now"); }, "Mailbox checked"); }}><FiRefreshCw size={15} /> Refresh mailbox</button>
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <span className="font-display font-bold text-[19px] flex-1">roat</span>
                <button className="icon-btn" title="Add person" onClick={() => setModal("add")}><FiUserPlus size={18} /></button>
                <button className="icon-btn" title="Create group" onClick={() => setModal("group")}><FiUsers size={17} /></button>
                <button className="icon-btn" title="Refresh mailbox" onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={16} /></button>
              </>
            )}
            <button className="icon-btn" title="Settings" onClick={() => setModal("settings")}><FiSettings size={19} /></button>
          </div>
        )}
        {!sidebarCollapsed && (
        <div className="flex items-center gap-2 px-3.5 pb-2 pt-2.5">
          <div className="relative flex-1">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#737373] pointer-events-none"><FiSearch size={16} /></span>
            <input className="field !bg-[#262626] !rounded-md" style={{ paddingLeft: 38, paddingTop: 8, paddingBottom: 8 }} placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        )}
        <div className="flex-1 overflow-y-auto px-2 pb-2 flex flex-col gap-0.5 min-h-0">
          {(snap.friend_requests?.length ?? 0) > 0 && (
            <>
              <button className={`flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-[#222222] text-left w-full ${sidebarCollapsed ? "justify-center px-2" : ""}`} onClick={() => { if (sidebarCollapsed) { setSidebarWidth(340); sidebarWidthRef.current = 340; try { localStorage.setItem("roat_sidebar_width", "340"); } catch {} setShowRequests(true); } else setShowRequests((v) => !v); }}>
                <span className="relative w-[46px] h-[46px] rounded-md bg-[#262626] flex items-center justify-center text-[#8a8a8a] shrink-0"><FiUserPlus size={19} />{sidebarCollapsed && <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded bg-[#3dd68c] text-black text-[11px] font-bold flex items-center justify-center ring-2 ring-[#1a1a1a]">{snap.friend_requests!.length}</span>}</span>
                {!sidebarCollapsed && (<>
                <span className="flex-1 text-[15px] font-medium">Friend requests</span>
                <span className="min-w-5 h-5 px-1.5 rounded bg-[#3dd68c] text-black text-[11px] font-bold flex items-center justify-center">{snap.friend_requests!.length}</span>
                </>)}
              </button>
              {showRequests && !sidebarCollapsed && (snap.friend_requests ?? []).map((r) => (
                <div key={r.userid} className="px-3 py-2.5 rounded-md bg-white/[0.03] flex flex-col gap-2 mb-1">
                  <button className="flex items-center gap-3 text-left w-full min-w-0" onClick={() => { setProfileUser(r.userid); setModal("profile"); }}>
                    <Avatar name={r.name || shortId(r.userid)} userid={r.userid} size={40} />
                    <span className="flex flex-col min-w-0 flex-1">
                      <strong className="text-sm font-semibold truncate">{r.name || shortId(r.userid)}</strong>
                      <span className="text-[11px] text-[#8a8a8a]">{fmtListTime(r.ts)} · wants to connect</span>
                    </span>
                  </button>
                  <div className="flex gap-2">
                    <button className="btn-primary flex-1 !py-1.5 !text-sm justify-center" onClick={() => void act(async () => { await call("accept_friend_request", { userid: r.userid }); }, "Friend added")}>Accept</button>
                    <button className="btn flex-1 justify-center !py-1.5 !text-sm" onClick={() => void act(async () => { await call("decline_friend_request", { userid: r.userid }); })}>Decline</button>
                  </div>
                </div>
              ))}
            </>
          )}
          {archivedEntries.length > 0 && (
            <>
              <button className={`flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-[#222222] text-left w-full ${sidebarCollapsed ? "justify-center px-2" : ""}`} onClick={() => setShowArchived((v) => !v)}>
                <span className="w-[46px] h-[46px] rounded-md bg-[#262626] flex items-center justify-center text-[#8a8a8a] shrink-0"><FiArchive size={19} /></span>
                {!sidebarCollapsed && (<>
                <span className="flex-1 text-[15px] font-medium">Archived chats</span>
                <span className="min-w-5 h-5 px-1.5 rounded bg-[#262626] text-[#a3a3a3] text-[11px] font-bold flex items-center justify-center">{archivedEntries.length}</span>
                </>)}
              </button>
              {showArchived && archivedEntries.map(renderEntry)}
            </>
          )}
          {mainEntries.map(renderEntry)}
          {mainEntries.length === 0 && archivedEntries.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 px-6 text-center">
              <Rings small />
              <p className="text-[#8a8a8a] text-sm m-0">No chats yet.<br />Add a person with their contact card to start.</p>
            </div>
          )}
        </div>

        {sidebarCollapsed ? (
          <div className="flex justify-center px-2 py-2.5">
            <Avatar name={snap.display_name || "You"} userid={snap.userid ?? "you"} size={36} />
          </div>
        ) : (
          <div className="flex items-center gap-2 px-3.5 py-2.5">
            <Avatar name={snap.display_name || "You"} userid={snap.userid ?? "you"} size={32} />
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-[13px] font-semibold leading-tight truncate">{snap.display_name || "You"}</span>
              <span className="text-[11px] text-[#737373] truncate">{nodeCount > 0 ? `${nodeCount} relay${nodeCount > 1 ? "s" : ""} configured` : "No relay configured"}{snap.outbox_len ? ` - ${snap.outbox_len} queued` : ""}</span>
            </div>
            <button className="icon-btn" title="Share my card" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}><FiCopy size={16} /></button>
          </div>
        )}

      </aside>

      <main className="flex-1 min-w-0 flex flex-col bg-[#111111] relative">
        {selected ? (
          <>
            <header className="flex items-center gap-3 px-4 py-2.5 bg-[#1a1a1a] relative z-20">
              <button className="flex items-center gap-3 text-left min-w-0 flex-1" onClick={() => { setInfoConv(selected); setShowInfoPane((v) => !v); }}>
                <Avatar name={selTitle} userid={selGroup ? selGroup.group_id : selected} size={40} />
                <span className="flex flex-col min-w-0">
                  <strong className="text-[15px] font-semibold leading-tight truncate">{selTitle}{selGroup && !selGroup.accepted ? " (invite)" : ""}</strong>
                  <span className="text-[13px] leading-tight truncate">
                    {typingActive ? (
                      <span className="text-[#d4d4d4]">typing
                        <span className="typing-dot" style={{ animationDelay: "0s" }}>.</span>
                        <span className="typing-dot" style={{ animationDelay: "0.15s" }}>.</span>
                        <span className="typing-dot" style={{ animationDelay: "0.3s" }}>.</span>
                      </span>
                    ) : selContact?.pending ? (
                      <span className="text-[#d4d4d4]">Friend request sent</span>
                    ) : selGroup ? (
                      <span className="text-[#8a8a8a]">{selGroup.members.length} members</span>
                    ) : (
                      <span className="text-[#8a8a8a]">sealed end-to-end</span>
                    )}
                  </span>
                </span>
              </button>
              <span className="flex-1" />
              <button className={`icon-btn ${showInfoPane ? "!bg-[#262626] !text-white" : ""}`} title="Toggle profile pane" onClick={() => { setInfoConv(selected); setShowInfoPane((v) => !v); }}><FiUser size={18} /></button>
              <button className="icon-btn" title="Search in conversation" onClick={() => setShowChatSearch((v) => !v)}><FiSearch size={18} /></button>
              {selGroup && !selGroup.accepted && (
                <button className="btn-primary" style={{ padding: "7px 14px" }} onClick={() => void act(async () => { await call("accept_group", { groupId: selGroup.group_id }); }, "Joined group")}>Join group</button>
              )}
            </header>

            {selRelayState === "err" && (
              <div className="px-4 py-2 bg-[#402020] text-[#ffb4a8] text-[13px] flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#ff8a7a] shrink-0" />
                Relay node unreachable — this chat is frozen. Sent messages queue sealed and deliver when it returns.
              </div>
            )}

            {showChatSearch && (
              <div className="flex items-center gap-2 px-4 py-2 bg-[#1a1a1a] fade-up">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#737373] pointer-events-none"><FiSearch size={15} /></span>
                  <input className="field !bg-[#262626]" style={{ paddingLeft: 38 }} placeholder="Search messages" value={chatQuery} onChange={(e) => setChatQuery(e.target.value)} autoFocus />
                </div>
                <span className="text-xs text-[#8a8a8a]">{chatQ ? history.length : ""}</span>
                <button className="icon-btn" onClick={() => { setShowChatSearch(false); setChatQuery(""); }}><FiX size={17} /></button>
              </div>
            )}

            <div
              ref={msgScrollRef}
              onScroll={(e) => { const el = e.currentTarget; stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 180; }}
              className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-1.5 min-h-0"
              style={wallpaper ? { backgroundImage: "radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px)", backgroundSize: "22px 22px" } : undefined}
            >
              <div className="flex flex-col gap-1.5 mt-auto">
              {history.map((m, i) => {
                const prev = history[i - 1];
                const showDay = !prev || dayLabel(prev.ts) !== dayLabel(m.ts);
                const grouped = chatLayout === "oneway" && !!prev && !showDay && prev.from_userid === m.from_userid && prev.dir === m.dir && !prev.deleted && !m.deleted && m.ts - prev.ts < 5 * 60 * 1000;
                return (
                  <div key={m.id} className="flex flex-col gap-1.5">
                    {showDay && <div className="self-center bg-[#262626]/85 text-[#a3a3a3] text-xs font-semibold rounded-full px-3 py-1 my-2 sticky top-0 z-10">{dayLabel(m.ts)}</div>}
                    {chatLayout === "oneway" ? renderMsg(selected, m, grouped) : <div className={`flex ${m.dir === "out" ? "justify-end" : "justify-start"}`}>{renderMsg(selected, m)}</div>}
                  </div>
                );
              })}
              {typingActive && (
                <div className="self-start bg-[#262626] rounded-md rounded-bl-md px-4 py-3 flex gap-1 items-center">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="typing-dot w-1.5 h-1.5 rounded-full bg-[#8a8a8a] inline-block" style={{ animationDelay: `${i * 0.16}s` }} />
                  ))}
                </div>
              )}
              {history.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-3 py-10">
                  <Rings small />
                  <p className="text-white font-semibold m-0">No messages yet</p>
                  <p className="text-[#8a8a8a] text-[13px] m-0">Messages are sealed with xsro before they reach a relay mailbox.</p>
                </div>
              )}
              </div>
            </div>

            <div className="px-4 pb-3.5 pt-1.5 relative">
              {editMsg && (
                <div className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 text-sm mb-0 border-b border-white/[0.04]">
                  <span className="text-[#d4d4d4] font-semibold">Edit message</span>
                  <button className="icon-btn !w-7 !h-7" onClick={() => { setEditMsg(null); setComposer(""); }}><FiX size={15} /></button>
                </div>
              )}
              {!editMsg && replyMsg && (
                <div className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 mb-0 border-b border-white/[0.04]">
                  <span className="border-l-2 border-[#d4d4d4] pl-2 min-w-0">
                    <span className="block text-xs font-bold text-[#d4d4d4]">{nameOf(replyMsg.from_userid)}</span>
                    <span className="block text-[13px] text-[#a3a3a3] truncate">{replyMsg.body || (replyMsg.file ? replyMsg.file.name : "")}</span>
                  </span>
                  <button className="icon-btn !w-7 !h-7 shrink-0" onClick={() => setReplyMsg(null)}><FiX size={15} /></button>
                </div>
              )}
              {pendingFiles.map((pf, pfIndex) => (
                <div key={pfIndex} className="flex items-center justify-between bg-[#1a1a1a] rounded-t-xl px-3.5 py-2 mb-0 border-b border-white/[0.04]">
                  <span className="flex items-center gap-2 text-sm min-w-0">{pf.mime.startsWith("image/") ? <img src={`data:${pf.mime};base64,${pf.data_b64}`} alt={pf.name} className="w-9 h-9 rounded object-cover shrink-0" /> : <FiFileText size={16} className="text-[#d4d4d4] shrink-0" />}<span className="truncate">{pf.name}</span><span className="text-[#8a8a8a] text-xs shrink-0">{fmtBytes(pf.size)}</span></span>
                  <button className="icon-btn !w-7 !h-7 shrink-0" onClick={() => setPendingFiles((v) => v.filter((_, i) => i !== pfIndex))}><FiX size={15} /></button>
                </div>
              ))}

              {mentionToken !== null && mentionFiltered.length > 0 && (
                <div className="absolute bottom-full left-4 mb-2 w-80 max-w-[90vw] bg-[#262626] rounded-md p-1.5 shadow-2xl z-40 fade-up flex flex-col">
                  <p className="text-[11px] font-bold text-[#8a8a8a] px-2 pt-1 pb-1.5 m-0">Mention</p>
                  {mentionFiltered.slice(0, 8).map((c, i) => (
                    <button key={c.userid} onMouseDown={(e) => { e.preventDefault(); acceptMention(c); }} onMouseEnter={() => setMentionIdx(i)} className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left w-full ${i === mentionIdx ? "bg-white/10" : ""}`}>
                      <Avatar name={c.name} userid={c.userid} size={28} />
                      <span className="text-sm font-medium truncate flex-1">{c.name}</span>
                      <span className="text-[11px] font-mono text-[#737373]">{shortId(c.userid)}</span>
                    </button>
                  ))}
                </div>
              )}

              {showEmoji && (
                <div className="absolute bottom-full left-4 mb-2 w-[340px] bg-[#262626] rounded-md p-3 shadow-2xl z-30 fade-up flex flex-col gap-2">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#737373] pointer-events-none"><FiSearch size={14} /></span>
                    <input className="field !bg-[#1a1a1a]" style={{ paddingLeft: 34, paddingTop: 7, paddingBottom: 7 }} placeholder="Search emoji" value={emojiQuery} onChange={(e) => setEmojiQuery(e.target.value)} />
                  </div>
                  <div className="flex gap-1 overflow-x-auto pb-0.5 shrink-0">
                    {EMOJI_CATS.map((cat) => (
                      <button key={cat.name} onClick={() => { setEmojiCat(cat.name); setEmojiQuery(""); }} className={`btn !px-2.5 !py-1 !text-xs shrink-0 ${emojiCat === cat.name && !emojiQuery.trim() ? "!bg-[#e5e5e5] !text-black" : ""}`}>{cat.name}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-8 gap-0.5 max-h-56 overflow-y-auto pr-0.5">
                    {(emojiQuery.trim()
                      ? EMOJI_CATS.flatMap((c) => c.emojis).filter(([em, nm]) => nm.includes(emojiQuery.trim().toLowerCase()) || em.includes(emojiQuery.trim()))
                      : (EMOJI_CATS.find((c) => c.name === emojiCat)?.emojis ?? [])
                    ).map(([em, nm]) => (
                      <button key={em + nm} title={nm} className="text-[22px] p-1 rounded hover:bg-white/10 transition-colors" onClick={() => insertEmoji(em)}>{em}</button>
                    ))}
                    {emojiQuery.trim() && EMOJI_CATS.flatMap((c) => c.emojis).filter(([em, nm]) => nm.includes(emojiQuery.trim().toLowerCase()) || em.includes(emojiQuery.trim())).length === 0 && (
                      <p className="col-span-8 text-center text-xs text-[#8a8a8a] py-3 m-0">No emoji matches "{emojiQuery.trim()}"</p>
                    )}
                  </div>
                  <p className="text-[11px] text-[#737373] m-0">Tap an emoji to insert it at the cursor</p>
                </div>
              )}

              <div className="flex items-center gap-1.5 bg-[#1a1a1a] rounded-md px-2 py-1.5 relative">
                <button className="icon-btn shrink-0" title="Emoji" onClick={() => setShowEmoji((v) => !v)}><FiSmile size={21} /></button>
                <input
                  ref={composerRef}
                  className="flex-1 bg-transparent border-none outline-none text-[15px] text-white placeholder-[#737373] px-1 py-2 min-w-0"
                  placeholder={selGroup && !selGroup.accepted ? "Join the group to message it" : "Message"}
                  value={composer}
                  disabled={!!(selGroup && !selGroup.accepted)}
                  onChange={(e) => { onComposerChange(e.target.value); syncMention(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
                  onKeyDown={(e) => {
                    if (mentionToken !== null && mentionFiltered.length > 0) {
                      if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx((i) => (i + 1) % mentionFiltered.length); return; }
                      if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx((i) => (i - 1 + mentionFiltered.length) % mentionFiltered.length); return; }
                      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); acceptMention(mentionFiltered[Math.min(mentionIdx, mentionFiltered.length - 1)]); return; }
                      if (e.key === "Escape") { setMentionToken(null); return; }
                    }
                    if (e.key === "Enter") void send();
                  }}
                />
                <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
                <button className="icon-btn shrink-0" title="Attach files (images compressed to 512 KB)" onClick={() => fileInputRef.current?.click()}><FiPaperclip size={20} /></button>
                <button
                  className="shrink-0 w-11 h-11 rounded-md flex items-center justify-center text-black shadow-lg transition-all disabled:opacity-40"
                  style={{ background: "#e5e5e5" }}
                  disabled={!composer.trim() && pendingFiles.length === 0}
                  onClick={() => void send()}
                  aria-label="Send message"
                >
                  <FiSend size={19} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8">
            <Rings />
            <h2 className="font-display font-bold text-[26px] m-0">Pick a conversation</h2>
            <p className="text-[#8a8a8a] text-sm m-0">Add a person with their contact card, or create a group.</p>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => setModal("add")}>Add a person</button>
              <button className="btn" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}>Share my card</button>
            </div>
          </div>
        )}
      </main>
      {showInfoPane && (infoGroup || infoContact) && (
        <aside className="w-[320px] shrink-0 bg-[#1a1a1a] border-l border-white/[0.06] flex flex-col min-h-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] shrink-0">
            <span className="font-semibold text-sm">{infoGroup ? "Group info" : "User info"}</span>
            <button className="icon-btn !w-8 !h-8" onClick={() => setShowInfoPane(false)} aria-label="Close info pane"><FiX size={16} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-0">
            {infoGroup && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={infoGroup.name} userid={infoGroup.group_id} size={84} />
                  <h4 className="font-display font-bold text-[20px] m-0">{infoGroup.name}</h4>
                  <span className="text-[#8a8a8a] text-[13px]">{infoGroup.members.length} members · owner {nameOf(infoGroup.owner_userid)}{infoGroup.owner_userid === snap.userid ? " (you)" : ""} · revision {infoGroup.revision}</span>
                </div>
                {infoGroup.owner_userid === snap.userid && (
                  <>
                    <label className="text-[13px] font-bold text-[#d4d4d4]">Group name</label>
                    <div className="flex gap-2">
                      <input className="field flex-1" value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)} />
                      <button className="btn" disabled={!renameDraft.trim() || renameDraft === infoGroup.name} onClick={() => void act(async () => { await call("rename_group", { groupId: infoGroup.group_id, name: renameDraft }); }, "Group renamed")}>Save</button>
                    </div>
                    {memberCandidates.length > 0 && (
                      <>
                        <label className="text-[13px] font-bold text-[#d4d4d4]">Add members</label>
                        <div className="flex flex-col gap-0.5 max-h-44 overflow-y-auto">
                          {memberCandidates.map((c) => (
                            <label key={c.userid} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                              <input type="checkbox" checked={addMembersSel.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setAddMembersSel((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                              <Avatar name={c.name} userid={c.userid} size={34} />
                              <span className="text-sm font-medium truncate">{c.name || shortId(c.userid)}</span>
                            </label>
                          ))}
                        </div>
                        <button className="btn self-start" disabled={!addMembersSel.length} onClick={() => void act(async () => { const ids = [...addMembersSel]; for (const id of ids) await call("add_group_member", { groupId: infoGroup.group_id, userid: id }); setAddMembersSel([]); }, "Member(s) added")}>Add selected{addMembersSel.length ? ` (${addMembersSel.length})` : ""}</button>
                      </>
                    )}
                    <label className="text-[13px] font-bold text-[#d4d4d4]">Add by contact card</label>
                    <textarea className="field font-mono !text-xs" rows={3} placeholder="Paste a contact card to add someone new" value={groupCardText} onChange={(e) => setGroupCardText(e.target.value)} />
                    <button className="btn self-start" disabled={!groupCardText.trim()} onClick={() => void (async () => { try { setBusy(true); const r = await call<{ userid: string }>("add_contact", { card: groupCardText, name: "" }); await call("add_group_member", { groupId: infoGroup.group_id, userid: r.userid }); setGroupCardText(""); await refresh(); showToast("Member added"); } catch (e) { setError(String(e)); } finally { setBusy(false); } })()}>Add from card</button>
                  </>
                )}
                <label className="text-[13px] font-bold text-[#d4d4d4] mt-1">Members</label>
                <div className="flex flex-col gap-0.5">
                  {infoGroup.members.map((uid) => (
                    <div key={uid} className="flex items-center gap-3 px-2 py-1.5 rounded-md hover:bg-white/[0.04] cursor-pointer" onClick={() => { setProfileUser(uid); setModal("profile"); }}>
                      <Avatar name={nameOf(uid)} userid={uid} size={38} />
                      <span className="flex flex-col min-w-0 flex-1">
                        <strong className="text-sm font-semibold truncate">{nameOf(uid)}{uid === snap.userid ? " (you)" : ""}</strong>
                        <span className="text-xs text-[#737373] font-mono truncate">{shortId(uid)}</span>
                      </span>
                      {uid === infoGroup.owner_userid && <span className="text-[11px] font-bold bg-white/10 rounded px-1.5 py-0.5 shrink-0">owner</span>}
                      {infoGroup.owner_userid === snap.userid && uid !== snap.userid && (removeFor === uid ? (
                        <button className="btn !py-1 !px-2.5 !text-xs !bg-[#5c2323] !text-[#ffb4a8] shrink-0" title="Tap again to confirm removal" onClick={(ev) => { ev.stopPropagation(); void act(async () => { await call("remove_group_member", { groupId: infoGroup.group_id, userid: uid }); setRemoveFor(null); }, "Member removed"); }}>Remove?</button>
                      ) : (
                        <button className="icon-btn !w-8 !h-8 hover:!text-red-300 shrink-0" title="Remove member" onClick={(ev) => { ev.stopPropagation(); setRemoveFor(uid); }}><FiX size={15} /></button>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 mt-1">
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: infoConv, pinned: !(snap.pinned ?? []).includes(infoConv) }); })}>
                    {(snap.pinned ?? []).includes(infoConv) ? "Unpin" : "Pin"} chat
                  </button>
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: infoConv, archived: !(snap.archived ?? []).includes(infoConv) }); setShowInfoPane(false); })}>
                    {(snap.archived ?? []).includes(infoConv) ? "Unarchive" : "Archive"} chat
                  </button>
                </div>
                <button
                  className={`btn justify-center ${leaveArmed ? "!bg-[#5c2323] !text-[#ffb4a8]" : "!text-[#ff8a7a]"}`}
                  onClick={() => {
                    if (!leaveArmed) { setLeaveArmed(true); return; }
                    void act(async () => {
                      await call("leave_group", { groupId: infoGroup.group_id });
                      setSelected(""); setShowInfoPane(false);
                    }, "Left group");
                  }}
                >
                  {leaveArmed ? "Tap again to confirm leave" : "Leave group"}
                </button>
              </>
            )}

            {infoContact && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={infoContact.name} userid={infoContact.userid} size={84} />
                  <h4 className="font-display font-bold text-[20px] m-0">{infoContact.name || shortId(infoContact.userid)}</h4>
                  <span className="text-[#737373] text-xs font-mono break-all text-center px-4">{infoContact.userid}</span>
                </div>
                <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                  <p className="flex items-center gap-2 font-bold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Fingerprints</p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{infoContact.recipient_key_id}</span></p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{infoContact.sender_key_id}</span></p>
                  <p className="text-[#737373] text-xs m-0 leading-relaxed">Only these keys can send you messages. Compare out-of-band to verify identity.</p>
                </div>
                {infoContact.pending && <p className="text-xs bg-[#262626] rounded-md px-3 py-2 m-0 leading-relaxed">Friend request sent — waiting for them to accept. They become a normal contact once they do.</p>}
                <div className="flex gap-2">
                  <button className="btn flex-1 justify-center" onClick={() => { setProfileUser(infoContact.userid); setModal("profile"); }}><FiUser size={15} /> View profile</button>
                  {infoContact.pending && <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: infoContact.userid }); }, "Friend request sent")}>Resend request</button>}
                </div>
                <div className="flex gap-2">
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: infoConv, pinned: !(snap.pinned ?? []).includes(infoConv) }); })}>
                    {(snap.pinned ?? []).includes(infoConv) ? "Unpin" : "Pin"} chat
                  </button>
                  <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: infoConv, archived: !(snap.archived ?? []).includes(infoConv) }); setShowInfoPane(false); setSelected(""); })}>
                    {(snap.archived ?? []).includes(infoConv) ? "Unarchive" : "Archive"} chat
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      )}


      {modal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-[2px] flex items-center justify-center z-50 p-4" onClick={() => setModal(null)}>
          <div className={`${modal === "settings" ? "w-[900px] h-[660px]" : "w-[480px]"} max-w-[96vw] max-h-[94vh] overflow-y-auto rounded-md bg-[#1a1a1a] p-6 shadow-2xl ring-1 ring-white/[0.06] flex flex-col gap-3 fade-up`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-[19px] m-0">
                {modal === "card" ? "My contact card" : modal === "add" ? "Add a person" : modal === "forward" ? "Forward message" : modal === "info" ? "Info" : modal === "group" ? "Create group" : modal === "addnode" ? "Add node" : modal === "addhub" ? "Add hub" : modal === "profile" ? "Profile" : "Settings"}
              </h3>
              <button className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><FiX size={19} /></button>
            </div>

            {modal === "card" && (
              <>
                <div className="mx-auto w-full max-w-[340px] rounded-xl bg-[#262626] ring-1 ring-white/10 overflow-hidden shadow-2xl mt-1">
                  <div className="h-1.5 bg-[#3dd68c]" />
                  <div className="p-5 flex flex-col items-center gap-3 text-center">
                    <div className="flex items-center gap-3 self-start">
                      <Avatar name={snap.display_name ?? ""} userid={snap.userid ?? ""} size={44} />
                      <div className="text-left min-w-0">
                        <p className="font-display font-bold text-[17px] m-0 truncate">{snap.display_name?.trim() || "roat user"}</p>
                        <p className="text-[#8a8a8a] text-xs m-0">on roat · sealed messenger</p>
                      </div>
                    </div>
                    <div className="bg-white rounded-lg p-3">
                      {snap.userid && <QRCode value={snap.userid} size={176} bgColor="#ffffff" fgColor="#111111" />}
                    </div>
                    <div className="w-full border-t border-dashed border-white/15 pt-3">
                      <p className="text-[10px] font-bold tracking-widest text-[#8a8a8a] m-0">USER ID</p>
                      <p className="font-mono text-[11px] break-all m-0 mt-1">{snap.userid}</p>
                      {snap.sender_key_id && <p className="font-mono text-[10px] text-[#737373] break-all m-0 mt-1" title={snap.sender_key_id}>signer {snap.sender_key_id.slice(0, 24)}…</p>}
                    </div>
                  </div>
                </div>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Share the card and the other person adds you. The QR carries your user ID for out-of-band comparison; the card text carries your keys.</p>
                <textarea className="field font-mono !text-xs" readOnly value={cardText} rows={6} />
                <div className="flex gap-2">
                  <button className="btn-primary flex-1" onClick={() => { void navigator.clipboard.writeText(cardText); showToast("Contact card copied"); }}>
                    <FiCopy size={15} /> Copy card
                  </button>
                  <button className="btn" onClick={() => { void navigator.clipboard.writeText(snap.userid ?? ""); showToast("User ID copied"); }}>
                    Copy user ID
                  </button>
                </div>
              </>
            )}

            {modal === "profile" && profileUser && (
              <>
                <div className="flex flex-col items-center gap-2 py-2">
                  <Avatar name={profileName} userid={profileUser} size={92} />
                  <h4 className="font-display font-bold text-[22px] m-0 text-center">{profileName}</h4>
                  {profileContact?.pending && <span className="text-[11px] font-bold bg-white/10 rounded px-2 py-0.5">friend request sent · pending</span>}
                  {!profileContact && <span className="text-[11px] font-bold bg-white/10 rounded px-2 py-0.5">not in your contacts yet</span>}
                  <span className="text-[#737373] text-xs font-mono break-all text-center px-4">{profileUser}</span>
                </div>
                <div className="flex gap-2 justify-center flex-wrap">
                  {profileContact ? (
                    <>
                      <button className="btn-primary" onClick={() => { setModal(null); void openConv(profileUser); }}>Message</button>
                      {profileContact.pending && <button className="btn" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: profileUser }); }, "Friend request sent")}>Resend friend request</button>}
                    </>
                  ) : profileDetail || profileReq ? (
                    <button className="btn-primary" onClick={() => void act(async () => { await call("send_friend_request", { toUserid: profileUser }); }, "Friend request sent")}>Send friend request</button>
                  ) : (
                    <button className="btn-primary" onClick={() => { void navigator.clipboard.writeText(profileUser); showToast("User ID copied"); }}>Copy user ID</button>
                  )}
                  <button className="btn" onClick={() => { void navigator.clipboard.writeText(profileUser); showToast("User ID copied"); }}><FiCopy size={15} /> Copy ID</button>
                </div>
                {profileReq && (
                  <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                    <p className="font-bold text-sm m-0">Friend request</p>
                    <p className="text-[#8a8a8a] text-xs m-0 leading-relaxed">They sent you their contact card. Accept to pin their keys and add them as a contact.</p>
                    <div className="flex gap-2">
                      <button className="btn-primary flex-1 justify-center !py-2" onClick={() => void act(async () => { await call("accept_friend_request", { userid: profileUser }); setModal(null); }, "Friend added")}>Accept request</button>
                      <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("decline_friend_request", { userid: profileUser }); setModal(null); })}>Decline</button>
                    </div>
                  </div>
                )}
                {(profileRecipKey || profileSenderKey) && (
                  <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-2">
                    <p className="flex items-center gap-2 font-bold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Fingerprints</p>
                    {profileRecipKey && <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{profileRecipKey}</span></p>}
                    {profileSenderKey && <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{profileSenderKey}</span></p>}
                    <p className="text-[#737373] text-xs m-0 leading-relaxed">Compare these out-of-band to verify this is the right person.</p>
                  </div>
                )}
                {profileGroups.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-[13px] font-bold text-[#d4d4d4] m-0">Shared groups</p>
                    {profileGroups.map((g) => (
                      <button key={g.group_id} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] text-left w-full" onClick={() => { setModal(null); void openConv(`group:${g.group_id}`); }}>
                        <Avatar name={g.name} userid={g.group_id} size={36} />
                        <span className="text-sm font-medium truncate flex-1">{g.name}</span>
                        <span className="text-[11px] text-[#8a8a8a]">{g.members.length} members</span>
                      </button>
                    ))}
                  </div>
                )}
                {profileContact && (
                  <div className="flex gap-2">
                    <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_pinned", { conv: profileUser, pinned: !(snap.pinned ?? []).includes(profileUser) }); })}>{(snap.pinned ?? []).includes(profileUser) ? "Unpin chat" : "Pin chat"}</button>
                    <button className="btn flex-1 justify-center" onClick={() => void act(async () => { await call("set_archived", { conv: profileUser, archived: !(snap.archived ?? []).includes(profileUser) }); setModal(null); })}>{(snap.archived ?? []).includes(profileUser) ? "Unarchive chat" : "Archive chat"}</button>
                  </div>
                )}
              </>
            )}

            {modal === "add" && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0 leading-relaxed">Paste a contact card someone shared with you. Their signing key gets pinned, so only their keys can message you.</p>
                <textarea className="field font-mono !text-xs" placeholder="Paste contact card" value={addCard} onChange={(e) => setAddCard(e.target.value)} rows={6} autoFocus />
                <input className="field" placeholder="Name for this contact (optional)" value={addName} onChange={(e) => setAddName(e.target.value)} />
                <button className="btn-primary" disabled={!addCard.trim()} onClick={() => void act(async () => {
                  await call("add_contact", { card: addCard, name: addName });
                  setAddCard(""); setAddName(""); setModal(null);
                }, "Person added")}>Add person</button>
              </>
            )}

            {modal === "forward" && forwardSrc && (
              <>
                <p className="text-[#8a8a8a] text-sm m-0">Choose where to forward this message.</p>
                <div className="flex flex-col gap-0.5 max-h-72 overflow-y-auto">
                  {[...contacts.map((c) => ({ conv: c.userid, title: c.name || shortId(c.userid), userid: c.userid })),
                    ...groups.filter((g) => g.accepted).map((g) => ({ conv: `group:${g.group_id}`, title: g.name, userid: g.group_id }))].map((dest) => (
                    <button key={dest.conv} className="flex items-center gap-3 px-2.5 py-2 rounded-md hover:bg-white/[0.05] text-left w-full"
                      onClick={() => void act(async () => {
                        await call("forward_msg", { srcConv: forwardSrc.conv, msgId: forwardSrc.id, destConv: dest.conv });
                        setForwardSrc(null); setModal(null);
                      }, "Forwarded")}>
                      <Avatar name={dest.title} userid={dest.userid} size={38} />
                      <strong className="text-sm font-semibold truncate">{dest.title}</strong>
                    </button>
                  ))}
                </div>
              </>
            )}

            {modal === "group" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Name your group and pick members. Invites are sent as sealed messages.</p>
                <input className="field" placeholder="Group name" value={groupName} onChange={(e) => setGroupName(e.target.value)} autoFocus />
                <label className="text-[13px] font-bold text-[#d4d4d4]">Members</label>
                <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto">
                  {contacts.map((c) => (
                    <label key={c.userid} className="flex items-center gap-3 px-2 py-2 rounded-md hover:bg-white/[0.04] cursor-pointer select-none">
                      <input type="checkbox" checked={groupMembers.includes(c.userid)} className="w-4 h-4 accent-neutral-300 shrink-0" onChange={(e) => setGroupMembers((v) => e.target.checked ? [...v, c.userid] : v.filter((x) => x !== c.userid))} />
                      <Avatar name={c.name} userid={c.userid} size={34} />
                      <span className="text-sm font-medium">{c.name || shortId(c.userid)}</span>
                    </label>
                  ))}
                  {contacts.length === 0 && <p className="text-[#8a8a8a] text-xs px-1 py-2">Add a person first, then create a group with them.</p>}
                </div>
                <button className="btn-primary" disabled={!groupName.trim() || groupMembers.length === 0} onClick={() => void act(async () => { await call("create_group", { name: groupName, memberUserids: groupMembers }); setGroupName(""); setGroupMembers([]); setModal(null); }, "Group created")}>Create group</button>
                {contacts.length > 0 && groupMembers.length === 0 && <p className="text-[#737373] text-xs m-0">Pick at least one member.</p>}
              </>
            )}

            {modal === "addnode" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Add a relay node by address. It will store sealed mailboxes for you and your contacts.</p>
                <label className="text-[13px] font-bold text-[#d4d4d4]">Node address (host:port or https://…)</label>
                <input className="field font-mono !text-[13px]" placeholder="203.0.113.7:4001 or https://relay.example.workers.dev" value={nodeAddrInput} onChange={(e) => setNodeAddrInput(e.target.value)} autoFocus />
                <button className="btn-primary" disabled={!nodeAddrInput.trim()} onClick={() => void act(async () => { await call("set_relays", { addrsCsv: [...(snap.nodes ?? []), nodeAddrInput.trim()].join(",") }); setNodeAddrInput(""); setModal(null); }, "Node added")}>Add node</button>
              </>
            )}
            {modal === "addhub" && (
              <>
                <p className="text-sm m-0 leading-relaxed text-[#8a8a8a]">Add a hub directory by address and fingerprint. The hub must prove its key on every reply.</p>
                <label className="text-[13px] font-bold text-[#d4d4d4]">Hub address (host:port)</label>
                <input className="field font-mono !text-[13px]" placeholder="hub.example:4002" value={hubAddrInput} onChange={(e) => setHubAddrInput(e.target.value)} autoFocus />
                <label className="text-[13px] font-bold text-[#d4d4d4]">Fingerprint</label>
                <input className="field font-mono !text-[13px]" placeholder="Hub pubkey fingerprint (recommended)" value={hubFpInput} onChange={(e) => setHubFpInput(e.target.value)} />
                <p className="text-[#737373] text-xs m-0">Shown as hub_id in the hub log. Leave empty to accept any hub key (less safe).</p>
                <button className="btn-primary" disabled={!hubAddrInput.trim()} onClick={() => void act(async () => { const entry = hubFpInput.trim() ? `${hubAddrInput.trim()}@${hubFpInput.trim()}` : hubAddrInput.trim(); await call("set_hubs", { csv: [...(snap.hubs ?? []), entry].join(",") }); setHubAddrInput(""); setHubFpInput(""); setModal(null); }, "Hub added, directory refreshed")}>Save hub</button>
              </>
            )}
            {modal === "settings" && (
                <div className="flex gap-5 flex-1 min-h-0">
                <div className="w-52 shrink-0 flex flex-col gap-1 sticky top-0 self-start">
                <div className="relative mb-3">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#737373] pointer-events-none"><FiSearch size={14} /></span>
                  <input className="field !bg-[#262626]" style={{ paddingLeft: 34 }} placeholder="Search settings..." value={settingsSearch} onChange={(e) => setSettingsSearch(e.target.value)} />
                </div>
                {SETTINGS_GROUPS.map((group) => {
                  const items = group.items.filter((it) => !settingsSearch.trim() || it.label.toLowerCase().includes(settingsSearch.trim().toLowerCase()));
                  if (!items.length) return null;
                  return (
                    <div key={group.label} className="flex flex-col gap-0.5 mb-3">
                      <span className="text-[11px] font-semibold text-[#737373] px-2.5 pb-1">{group.label}</span>
                      {items.map((item) => { const Icon = item.icon; return (
                        <button key={item.id} onClick={() => setSettingsTab(item.id)} className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm w-full text-left transition-colors ${settingsTab === item.id ? "bg-[#262626] text-white font-semibold" : "text-[#8a8a8a] hover:bg-white/[0.04] hover:text-white"}`}><Icon size={16} />{item.label}</button>
                      ); })}
                    </div>
                  );
                })}
              </div>
              <div className="flex-1 min-w-0 flex flex-col gap-3">
                <div className="shrink-0">
                  <h3 className="font-display font-bold text-[20px] m-0">{SETTINGS_META[settingsTab].title}</h3>
                  <p className="text-[#8a8a8a] text-[13px] m-0 mt-1">{SETTINGS_META[settingsTab].desc}</p>
                </div>
                <div className="bg-[#262626] rounded-md p-4 flex flex-col gap-3">
                {settingsTab === "general" && (<>
                <label className="text-[13px] font-bold text-[#d4d4d4]">Display name</label>
                <input className="field" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Your name" />
                <button className="btn self-start" onClick={() => void act(async () => { await call("set_display_name", { name: nameDraft }); }, "Name saved")}>Save name</button>
                <label className="text-[13px] font-bold text-[#d4d4d4] mt-2">Your user ID</label>
                <p className="font-mono text-xs break-all m-0 bg-[#111111] rounded-md px-3.5 py-3">{snap.userid}</p>
                <button className="btn self-start" onClick={() => void act(async () => { setCardText(await call<string>("export_card")); setModal("card"); })}><FiCopy size={15} /> Share my contact card</button>
                </>)}

                {settingsTab === "network" && (<>
                <label className="text-[13px] font-bold text-[#d4d4d4]">Relay nodes</label>
                <p className="text-[#737373] text-xs m-0">Nodes store your sealed mailboxes. Clients deposit to up to 3 replicas picked by recipient hash.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(snap.nodes ?? []).map((addr) => {
                    const st = (snap.node_status ?? []).find((n) => n.addr === addr);
                    const dotCls = st?.state === "ok" ? "bg-[#3dd68c]" : st?.state === "err" ? "bg-[#ff8a7a]" : "bg-[#8a8a8a]/40";
                    const dotTitle = st?.state === "ok" ? `Reachable${st.at_ms ? ` · checked ${new Date(st.at_ms).toLocaleTimeString()}` : ""}` : st?.state === "err" ? `Unreachable: ${st.error ?? "unknown error"}` : "Not checked yet";
                    return (
                    <div key={addr} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-3 h-3 rounded-[4px] shrink-0 ${dotCls}`} title={dotTitle} aria-label={dotTitle} />
                        <span className="text-[10px] font-bold tracking-wide bg-white/10 rounded px-1.5 py-0.5">NODE</span>
                        <span className="flex-1" />
                        <button className="icon-btn !w-6 !h-6" title="Remove node" onClick={() => void act(async () => { await call("set_relays", { addrsCsv: (snap.nodes ?? []).filter((a) => a !== addr).join(",") }); })}><FiX size={13} /></button>
                      </div>
                      <span className="font-mono text-xs break-all">{addr}</span>
                    </div>
                    );
                  })}
                  <button className="border border-dashed border-white/[0.12] rounded-md p-3 flex items-center justify-center gap-2 text-sm text-[#8a8a8a] hover:text-white hover:border-white/25 transition-colors min-h-[64px]" onClick={() => setModal("addnode")}><FiPlus size={15} /> Add node</button>
                </div>
                {(snap.nodes?.length ?? 0) === 0 && <p className="text-[#8a8a8a] text-xs m-0">No relays configured. Add a node or a hub below.</p>}
                <div className="flex gap-2">
                  <button className="btn" onClick={() => void act(async () => { await call("poll_now"); }, "Mailbox checked")}><FiRefreshCw size={15} /> Poll mailbox now</button>
                  <button className="btn" onClick={() => void act(async () => { await call("refresh_directory"); }, "Directory refreshed")}>Refresh directory</button>
                </div>

                <label className="text-[13px] font-bold text-[#d4d4d4] mt-2">Hubs (directory)</label>
                <p className="text-[#737373] text-xs m-0">Hubs list live relay nodes by signed heartbeat directory. They never see your messages.</p>
                <div className="grid grid-cols-2 gap-2">
                  {(snap.hubs ?? []).map((h) => {
                    const [addr, fp] = h.split("@");
                    return (
                      <div key={h} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold tracking-wide bg-white/10 rounded px-1.5 py-0.5">HUB</span>
                          <span className="flex-1" />
                          <button className="icon-btn !w-6 !h-6" title="Remove hub" onClick={() => void act(async () => { await call("set_hubs", { csv: (snap.hubs ?? []).filter((x) => x !== h).join(",") }); })}><FiX size={13} /></button>
                        </div>
                        <span className="font-mono text-xs break-all">{addr}</span>
                        {fp && <span className="font-mono text-[10px] text-[#737373] truncate" title={fp}>fp {fp.slice(0, 12)}...</span>}
                      </div>
                    );
                  })}
                  <button className="border border-dashed border-white/[0.12] rounded-md p-3 flex items-center justify-center gap-2 text-sm text-[#8a8a8a] hover:text-white hover:border-white/25 transition-colors min-h-[64px]" onClick={() => setModal("addhub")}><FiPlus size={15} /> Add hub</button>
                </div>

                {(snap.discovered?.length ?? 0) > 0 && (<>
                <label className="text-[13px] font-bold text-[#d4d4d4] mt-2">Discovered via hubs</label>
                <p className="text-[#737373] text-xs m-0">Live nodes from hub directories. Add one to pin it as your relay.</p>
                <div className="grid grid-cols-2 gap-2">
                  {snap.discovered!.map((d) => {
                    const added = (snap.nodes ?? []).includes(d.addr);
                    return (
                      <div key={d.addr + d.type} className="bg-[#1a1a1a] rounded-md p-3 flex flex-col gap-1.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold tracking-wide bg-white/10 rounded px-1.5 py-0.5">{d.type.toUpperCase()}</span>
                          <span className="flex-1" />
                          <span className="text-[11px] text-[#737373]">{d.capacity} slots{d.region ? ` - ${d.region}` : ""}</span>
                        </div>
                        <span className="font-mono text-xs break-all">{d.addr}</span>
                        {added ? (
                          <span className="text-xs text-[#8a8a8a]">Added</span>
                        ) : (
                          <button className="btn self-start !py-1 !px-2.5 !text-xs" onClick={() => void act(async () => { await call("set_relays", { addrsCsv: [...(snap.nodes ?? []), d.addr].join(",") }); }, "Node added")}><FiPlus size={13} /> Add</button>
                        )}
                      </div>
                    );
                  })}
                </div>
                </>)}
                </>)}
                {settingsTab === "appearance" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Theme</p><p className="text-[#737373] text-xs m-0 mt-0.5">Dark or light interface</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["dark", "Dark"], ["light", "Light"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setTheme(v)} className={`px-3.5 py-1.5 rounded text-sm font-semibold transition-colors ${theme === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Text size</p><p className="text-[#737373] text-xs m-0 mt-0.5">Scales text across the app</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["15px", "Small"], ["16px", "Default"], ["17px", "Large"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setFontSize(v)} className={`px-3 py-1.5 rounded text-sm font-semibold transition-colors ${fontSize === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Chat layout</p><p className="text-[#737373] text-xs m-0 mt-0.5">Normal bubbles, or one-way Discord-style list</p></div>
                  <div className="flex bg-[#1a1a1a] rounded-md p-0.5 shrink-0">
                    {([["normal", "Normal"], ["oneway", "One-way"]] as const).map(([v, l]) => (
                      <button key={v} onClick={() => setChatLayout(v)} className={`px-3.5 py-1.5 rounded text-sm font-semibold transition-colors ${chatLayout === v ? "bg-[#e5e5e5] text-black" : "text-[#8a8a8a]"}`}>{l}</button>
                    ))}
                  </div>
                </div>
                </>)}
                {settingsTab === "notifications" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Enable notifications</p><p className="text-[#737373] text-xs m-0 mt-0.5">Desktop alerts for incoming messages and friend requests</p></div>
                  <Toggle on={notifEnabled} onChange={setNotifEnabled} />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Show message previews</p><p className="text-[#737373] text-xs m-0 mt-0.5">Include message text in alerts (off = generic “New message”)</p></div>
                  <Toggle on={notifPreview} onChange={setNotifPreview} />
                </div>
                <p className="text-[#737373] text-xs m-0 leading-relaxed">Notifications are skipped while you're viewing that chat with roat focused. @mentions are flagged in the alert.</p>
                <button className="btn self-start" onClick={() => void fireNotify("roat", "Notifications are working")}>Send test notification</button>
                </>)}
                {settingsTab === "chats" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Chat wallpaper</p><p className="text-[#737373] text-xs m-0 mt-0.5">Subtle dot pattern behind messages</p></div>
                  <Toggle on={wallpaper} onChange={setWallpaper} />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Compact density</p><p className="text-[#737373] text-xs m-0 mt-0.5">Tighter chat list and bubbles</p></div>
                  <Toggle on={densityCompact} onChange={setDensityCompact} />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Delivery status</p><p className="text-[#737373] text-xs m-0 mt-0.5">Ticks and Sent/Delivered/Read labels on your messages</p></div>
                  <Toggle on={showStatus} onChange={setShowStatus} />
                </div>
                </>)}
                {settingsTab === "lock" && (<>
                <label className="text-[13px] font-bold text-[#d4d4d4] mt-2">App lock</label>
                <p className="text-[#737373] text-xs m-0 leading-relaxed">Optional PIN for this device screen only. Your identity stays sealed by your recovery phrase underneath, and this device still unlocks automatically after a restart until the PIN was enabled.</p>
                {!snap.lock_enabled ? (
                  <>
                    <input className="field" type="password" placeholder="New PIN (4+ characters)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                    <input className="field" type="password" placeholder="Repeat PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                    <button className="btn self-start" disabled={busy || pinNew.length < 4 || pinNew !== pinConfirm}
                      onClick={() => void act(async () => { await call("set_lock_pin", { pin: pinNew, currentPin: null }); setPinNew(""); setPinConfirm(""); }, "App lock enabled")}>Enable app lock</button>
                  </>
                ) : (
                  <>
                    <input className="field" type="password" placeholder="Current PIN" value={pinCurrent} onChange={(e) => setPinCurrent(e.target.value)} />
                    <input className="field" type="password" placeholder="New PIN (leave blank to keep)" value={pinNew} onChange={(e) => setPinNew(e.target.value)} />
                    <input className="field" type="password" placeholder="Repeat new PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value)} />
                    <div className="flex gap-2">
                      <button className="btn" disabled={busy || pinNew.length < 4 || pinNew !== pinConfirm}
                        onClick={() => void act(async () => { await call("set_lock_pin", { pin: pinNew, currentPin: pinCurrent }); setPinNew(""); setPinConfirm(""); setPinCurrent(""); }, "PIN changed")}>Change PIN</button>
                      <button className="btn !text-[#ff8a7a]" disabled={busy || !pinCurrent}
                        onClick={() => void act(async () => { await call("remove_lock_pin", { currentPin: pinCurrent }); setPinCurrent(""); }, "App lock removed")}>Remove lock</button>
                    </div>
                    <label className="text-[13px] font-bold text-[#d4d4d4]">Auto-lock after inactivity</label>
                    <select className="field" style={{ colorScheme: theme === "light" ? "light" : "dark" }} value={String(snap.lock_timeout_sec ?? 0)}
                      onChange={(e) => void act(async () => { await call("set_lock_timeout", { sec: Number(e.target.value) }); })}>
                      <option value="0">Never</option>
                      <option value="60">1 minute</option>
                      <option value="300">5 minutes</option>
                      <option value="900">15 minutes</option>
                      <option value="3600">1 hour</option>
                    </select>
                  </>
                )}

                </>)}
                {settingsTab === "advanced" && (<>
                <label className="text-[13px] font-bold text-[#d4d4d4] mt-2">Advanced</label>
                <div className="bg-[#111111] rounded-md p-4 flex flex-col gap-3">
                  <p className="font-bold text-sm m-0">Backup</p>
                  <p className="text-[#737373] text-xs m-0 leading-relaxed">Export your encrypted state file to Downloads. Keep it with your recovery phrase: the backup alone cannot unlock without it.</p>
                  <button className="btn self-start" onClick={() => void act(async () => { const r = await call<{ path: string }>("export_state_backup"); showToast(`Backup saved: ${r.path}`); })}>Export backup</button>
                  <p className="text-[#737373] text-xs m-0 leading-relaxed">Import a backup replaces this device's current account state. Afterwards unlock with the recovery phrase for that backup.</p>
                  <input ref={importInputRef} type="file" accept=".sealed,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; setImportName(f.name); setImportArmed(false); const r = new FileReader(); r.onload = () => setImportText(String(r.result ?? "")); r.readAsText(f); e.target.value = ""; }} />
                  <div className="flex gap-2 items-center">
                    <button className="btn" onClick={() => importInputRef.current?.click()}>Choose backup file</button>
                    {importName && <span className="text-xs text-[#8a8a8a] font-mono truncate">{importName}</span>}
                  </div>
                  <button className="btn self-start !text-[#ff8a7a]" disabled={busy || !importText} onClick={() => { if (!importArmed) { setImportArmed(true); showToast("Tap Import again to replace current account state"); return; } void act(async () => { await call("import_state_backup", { content: importText }); setImportText(""); setImportName(""); setImportArmed(false); setSelected(""); }); }}>
                    {importArmed ? "Tap again to import backup" : "Import backup"}
                  </button>
                  <div className="h-px bg-white/10 my-1" />
                  <p className="font-bold text-sm m-0 text-[#ff8a7a]">Forget account</p>
                  <p className="text-[#737373] text-xs m-0 leading-relaxed">Removes your identity, chats and device key from this device only. The same recovery phrase can restore the identity anywhere else.</p>
                  {resetButton}
                </div>
                </>)}
                {settingsTab === "about" && (<>
                <div className="flex flex-col items-center gap-3 py-4">
                  <img src="/logo.png" alt="roat logo" className="w-20 h-20 rounded-md shadow-lg select-none" />
                  <p className="font-display font-bold text-[26px] m-0">roat</p>
                  <p className="text-[#8a8a8a] text-sm text-center m-0 max-w-[340px] leading-relaxed">Seed-only decentralized messenger with xsro-sealed messages and relay mailboxes. Version {appVersion || "0.1.0"}</p>
                  <p className="text-[#666666] text-[11px] m-0">Interface designed with LavUIX</p>
                </div>
                </>)}
                {settingsTab === "updates" && (<>
                <div className="flex items-center justify-between gap-4 py-1">
                  <div><p className="text-sm font-semibold m-0">Automatic update checks</p><p className="text-[#737373] text-xs m-0 mt-0.5">Check GitHub releases when roat starts and tell you about a new version</p></div>
                  <Toggle on={autoUpdate} onChange={setAutoUpdate} />
                </div>
                <div className="h-px bg-white/[0.06]" />
                <p className="text-sm m-0">Current version <span className="font-mono font-semibold">{appVersion || "..."}</span></p>
                <div className="flex gap-2 items-center">
                  <button className="btn" disabled={updChecking} onClick={() => void runUpdateCheck(true)}><FiRefreshCw size={15} /> {updChecking ? "Checking..." : "Check now"}</button>
                  {updCurrent && !updInfo && <span className="text-xs text-[#3dd68c] font-semibold">You're on the latest version</span>}
                </div>
                {updError && <p className="text-[#ff8a7a] text-sm m-0">{updError}</p>}
                {updInfo && (
                  <div className="bg-[#1a1a1a] rounded-md p-4 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm m-0">Version {updInfo.tag} is available</p>
                      <p className="text-[#737373] text-xs m-0 mt-0.5">Download the new build from GitHub releases.</p>
                    </div>
                    <button className="btn-primary shrink-0" style={{ padding: "8px 14px" }} onClick={() => void call("open_external", { url: updInfo.url }).catch(() => undefined)}>Download</button>
                  </div>
                )}
                </>)}
                {settingsTab === "security" && (<>
                <div className="bg-[#111111] rounded-md p-4 mt-2 flex flex-col gap-2">
                  <p className="flex items-center gap-2 font-bold text-sm m-0 text-[#d4d4d4]"><FiShield size={16} /> Security</p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Recipient key<br /><span className="text-[#e8e5e0]">{snap.recipient_key_id}</span></p>
                  <p className="font-mono text-xs text-[#8a8a8a] m-0 break-all">Signer key<br /><span className="text-[#e8e5e0]">{snap.sender_key_id}</span></p>
                  <p className="text-[#737373] text-xs m-0 leading-relaxed">There is no forward secrecy in the xsro envelope yet, so recorded messages decrypt if a recipient key leaks. This device stays unlocked with an encrypted device key stored only here; delete device.key in the app data folder to require the phrase again.</p>
                  <p className="text-[#47586b] text-[11px] m-0">Interface designed with LavUIX</p>
                </div>

                <button className="btn self-start !text-[#ff8a7a]" onClick={() => void act(async () => {
                  if (snap.lock_enabled) {
                    await call("lock_ui");
                  } else {
                    await call("lock_cmd");
                    setSelected("");
                  }
                  setModal(null);
                })}>
                  <FiLock size={15} /> Lock roat
                </button>
                <button className="btn self-start" onClick={() => void act(async () => { await call("delete_device_key"); }, "Next launch will require your recovery phrase")}>Require recovery phrase on next launch</button>
                </>)}
                </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {ctxMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }} />
          <div className="fixed z-50 w-[224px] bg-[#242424] rounded-md shadow-2xl ring-1 ring-white/10 p-1.5 flex flex-col" style={{ left: Math.min(ctxMenu.x, window.innerWidth - 236), top: Math.min(ctxMenu.y, window.innerHeight - 360) }}>
            {ctxMenu.kind === "msg" && ctxMenu.msg && (<>
              <div className="flex flex-wrap items-center justify-center gap-1 py-1.5 border-b border-white/[0.06] mb-1">
                {REACTIONS.map((em) => (
                  <button key={em} className="text-xl hover:scale-125 transition-transform px-1" onClick={() => { void toggleReaction(ctxMenu.conv, ctxMenu.msg!, em); setCtxMenu(null); }}>{em}</button>
                ))}
              </div>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setReplyMsg(ctxMenu.msg!); setEditMsg(null); setCtxMenu(null); composerRef.current?.focus(); }}><FiCornerUpLeft size={15} /> Reply</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setForwardSrc({ conv: ctxMenu.conv, id: ctxMenu.msg!.id }); setModal("forward"); setCtxMenu(null); }}><FiShare2 size={15} /> Forward</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { void navigator.clipboard.writeText(ctxMenu.msg!.body); showToast("Copied"); setCtxMenu(null); }}><FiCopy size={15} /> Copy text</button>
              {ctxMenu.msg.dir === "out" && !ctxMenu.msg.deleted && !ctxMenu.msg.file && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setEditMsg(ctxMenu.msg!); setReplyMsg(null); setComposer(ctxMenu.msg!.body); setCtxMenu(null); }}><FiEdit2 size={15} /> Edit</button>
              )}
              {ctxMenu.msg.file && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("download_attachment", { conv: ctxMenu.conv, msgId: ctxMenu.msg!.id }); }, "Saved to Downloads"); }}><FiDownload size={15} /> Download file</button>
              )}
              {ctxMenu.msg.dir === "out" && (
                <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full text-[#ff8a7a]" onClick={() => { setCtxMenu(null); void act(async () => { await call("send_delete_msg", { conv: ctxMenu.conv, targetId: ctxMenu.msg!.id }); }, "Message deleted"); }}><FiTrash2 size={15} /> Delete</button>
              )}
            </>)}
            {ctxMenu.kind === "chat" && ctxEntry && (<>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { void openConv(ctxMenu.conv); setCtxMenu(null); }}><FiMessage size={15} /> Open chat</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setInfoConv(ctxMenu.conv); setShowInfoPane(true); setCtxMenu(null); }}><FiUser size={15} /> View profile</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_pinned", { conv: ctxMenu.conv, pinned: !ctxEntry.pinned }); }); }}>{ctxEntry.pinned ? <FiPinFill size={15} /> : <FiPin size={15} />} {ctxEntry.pinned ? "Unpin chat" : "Pin chat"}</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("set_archived", { conv: ctxMenu.conv, archived: !ctxEntry.archived }); }); }}><FiArchive size={15} /> {ctxEntry.archived ? "Unarchive chat" : "Archive chat"}</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full" onClick={() => { setCtxMenu(null); void act(async () => { await call("read_conversation", { conv: ctxMenu.conv }); }); }}><FiCheck size={15} /> Mark as read</button>
              <button className="flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-sm hover:bg-white/[0.06] w-full text-[#ff8a7a]" onClick={() => { setCtxMenu(null); void act(async () => { await call("delete_conversation", { conv: ctxMenu.conv }); if (selected === ctxMenu.conv) { setSelected(""); setShowInfoPane(false); } }); }}><FiTrash2 size={15} /> Delete chat</button>
            </>)}
          </div>
        </>
      )}


      {dragOver && (
        <div className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center pointer-events-none">
          <div className="border-2 border-dashed border-white/40 rounded-md px-10 py-8 text-center">
            <p className="text-lg font-semibold m-0">Drop to send</p>
            <p className="text-sm text-[#8a8a8a] m-0 mt-1">Images are compressed if needed (max 512 KB)</p>
          </div>
        </div>
      )}
      {lightbox && (
        <div className="fixed inset-0 z-[90] bg-black/90 flex flex-col items-center justify-center p-6" onClick={() => setLightbox(null)}>
          <img src={lightbox.src} alt={lightbox.name} className="max-h-[80vh] max-w-[92vw] object-contain rounded-md shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <div className="flex items-center gap-3 mt-4" onClick={(e) => e.stopPropagation()}>
            <span className="text-sm text-[#d4d4d4] font-mono">{lightbox.name} - {fmtBytes(lightbox.size)}</span>
            <button className="btn" onClick={() => void act(async () => { await call("download_attachment", { conv: lightbox.conv, msgId: lightbox.msgId }); }, "Saved to Downloads")}><FiDownload size={15} /> Download</button>
            <button className="icon-btn" onClick={() => setLightbox(null)} aria-label="Close image viewer"><FiX size={18} /></button>
          </div>
        </div>
      )}

      {errEl}{toastEl}
    </div>
  );
}
