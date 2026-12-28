import clsx from "clsx";
import { MentionSuggestions, activeMention, insertMention } from "./mentionSuggest";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import { UploadBadge } from "./uploadBadge";
import { AtSign, Camera, ChevronRight, Clapperboard, Eye, Hash, Image as ImageIcon, ImagePlus, ImageOff, Images, Maximize2, RefreshCw, RotateCcw, ShieldCheck, Tag, Type, Users, Video, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Card, Modal, buttonClass } from "../components/ui";
import { Message, Spinner } from "../public/auth/AuthUi";
import {
  AppApiError,
  LIMITS,
  messageFor,
  type MediaStatus,
  type PhotoLinks,
  type Post,
  type ReactionOriginal,
} from "./api";
import { useAppApi, useMyProfile } from "./AppApiContext";
import { PictureAvatar } from "./avatars";
import { ErrorNote, When } from "./components";
import { ConfirmSheet } from "./confirm";
import { preparePhoto } from "./photoPrep";
import { NO_CATEGORY, SubjectPicker, hasLabels, usePostLabelOptions, useTopicList, type PostCategory } from "./content";
import { VIDEO_ACCEPT, useVideoStatus } from "./video";
import { MEDIA_MAX_HEIGHT, MEDIA_RATIO_MAX, MEDIA_RATIO_MIN, mediaFrameRatio } from "./mediaFrame";
import { useFeaturesState } from "./onboarding";
import { useDesignV3On } from "./designV2";
import { TakeCapture } from "./takeCapture";
import { CameraNotice, FullScreenCamera, LiveCamera, firstKind, requestCamera, type CameraKind, type CameraProblem } from "./liveCamera";
import { releaseCreateCamera, takeCreateCamera, takeCreateFile, useCreateCameraSignal } from "./createCamera";
import { QuickPickTiles } from "./quickPicks";
// v8 redesign (design_v3 only): Create's Quick Picks in colour and the feed preview (bucket profile-create).
import { V8ComposePreview, V8ComposeRows, V8QuickPicks, V8SkinPicker, V8StoryField } from "./v8/createV8";
import { personStyle } from "./v8/person";
// Splitpost v8.1 (design_v3, 20270131600000): the post's colour skin and long-form story, where the server keeps them.
import { STORY_LIMIT, usePostExtrasAvailable } from "./postExtras";
import type { PostSkinChoice } from "./postSkins";
import { createPortal, flushSync } from "react-dom";
import { useFullScreenLayer } from "./memberChrome";
import { useCreatorStylingOn } from "./postStyle";
import { StylePanel } from "./stylePanel";
import { PLAIN, fitMarks, isPlain, shiftMarks, type TextStyle } from "./textStyle";
import {
  PublishJob,
  VideoTask,
  canRetry,
  isActive,
  publishingCopy,
  videoDraftCopy,
  type NewPost,
  type PublishInput,
  type PublishSnapshot,
  type VideoTaskState,
} from "./publishing";
import { createMemberPost, useJob, usePublishing } from "./publishingStore";
// v8.3: a video's Thumbnail (its cover), chosen from a frame or a photo; sent to the video's own poster slot.
import { CoverPicker } from "./coverPicker";

/**
 * Photo posts (Build 5.3).
 *
 * The browser only resizes: it sends a JPEG of at most 1600 px to the
 * post-media Edge Function, which checks the member with the database,
 * decodes it, and stores two fresh copies (1600 px and an 800 px feed copy)
 * privately. Posts show the feed copy through signed links (an hour), fetched
 * in batches and refetched when one fails; the full photo opens on request.
 * Photo posting appears only while the founder has it switched on.
 */

export const DESCRIPTION_MAX = 250;

// ---------------------------------------------------------------------------
// Whether photos are on, and the link cache.

type Entry = {
  state: "loading" | "ok" | "none";
  links: PhotoLinks | null;
  until: number;
  refetched: boolean;
};
type Store = {
  get(id: string): Entry | undefined;
  request(id: string): void;
  failed(id: string): void;
  retry(id: string): void;
  version: number;
};
const PhotoContext = createContext<{ enabled: boolean; store: Store | null }>({
  enabled: false,
  store: null,
});
const LINK_MS = 50 * 60_000;
const MISS_MS = 60_000;

/** Loads whether photo posting is on, and caches photo links. Never blocks the app. */
export function MediaProvider({ children }: { children: ReactNode }) {
  const api = useAppApi();
  const [enabled, setEnabled] = useState(false);
  const cache = useRef(new Map<string, Entry>());
  const queue = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    api.photoStatus().then(
      (on) => live && setEnabled(on),
      () => live && setEnabled(false),
    );
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [api]);
  const flush = useCallback(async () => {
    timer.current = null;
    const ids = [...queue.current];
    queue.current.clear();
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      let links: Record<string, PhotoLinks> = {};
      try {
        links = await api.photoLinks(chunk);
      } catch {
        links = {};
      }
      const now = Date.now();
      for (const id of chunk) {
        const prev = cache.current.get(id);
        const refetched = prev?.refetched ?? false;
        cache.current.set(
          id,
          links[id]
            ? { state: "ok", links: links[id], until: now + LINK_MS, refetched }
            : { state: "none", links: null, until: now + MISS_MS, refetched },
        );
      }
    }
    setVersion((v) => v + 1);
  }, [api]);
  const request = useCallback(
    (id: string) => {
      const hit = cache.current.get(id);
      if (hit && (hit.state === "loading" || hit.until > Date.now())) return;
      cache.current.set(id, {
        state: "loading",
        links: null,
        until: 0,
        refetched: hit?.refetched ?? false,
      });
      queue.current.add(id);
      if (!timer.current) timer.current = setTimeout(() => void flush(), 25);
    },
    [flush],
  );
  // An image failed (an expired or deleted link): fetch a fresh link, once.
  const failed = useCallback(
    (id: string) => {
      const hit = cache.current.get(id);
      if (hit?.state === "loading") return;
      if (hit?.refetched && hit.state === "ok") {
        // A fresh link failed too: show "couldn't load" (Try again asks once more).
        cache.current.set(id, {
          state: "none",
          links: null,
          until: Date.now() + MISS_MS,
          refetched: false,
        });
        setVersion((v) => v + 1);
        return;
      }
      cache.current.set(id, {
        state: "none",
        links: null,
        until: 0,
        refetched: true,
      });
      request(id);
      setVersion((v) => v + 1);
    },
    [request],
  );
  // The member asked to try again: a fresh fetch, and a later failure may refetch once more.
  const retry = useCallback(
    (id: string) => {
      cache.current.set(id, {
        state: "none",
        links: null,
        until: 0,
        refetched: false,
      });
      request(id);
      setVersion((v) => v + 1);
    },
    [request],
  );
  const store: Store = {
    get: (id) => cache.current.get(id),
    request,
    failed,
    retry,
    version,
  };
  return (
    <PhotoContext.Provider value={{ enabled, store }}>
      {children}
    </PhotoContext.Provider>
  );
}

export function usePhotosEnabled(): boolean {
  return useContext(PhotoContext).enabled;
}

/** Links for one post's photo: undefined while loading, null if there are none (or they failed). */
export function usePhotoLinks(postId: string): {
  links: PhotoLinks | null | undefined;
  retry: () => void;
  failed: () => void;
} {
  const { store } = useContext(PhotoContext);
  useEffect(() => {
    store?.request(postId);
  }, [store, postId]);
  const e = store?.get(postId);
  return {
    links:
      !e || e.state === "loading"
        ? undefined
        : e.state === "ok"
          ? e.links
          : null,
    retry: () => store?.retry(postId),
    failed: () => store?.failed(postId),
  };
}

// ---------------------------------------------------------------------------
// A post's photo, and the larger view.

/** UX-35: the shape a photo card reserves: the stored ratio, held between 4:5 and 1.91:1 (shared with videos). */
export const PHOTO_RATIO_MIN = MEDIA_RATIO_MIN;
export const PHOTO_RATIO_MAX = MEDIA_RATIO_MAX;
/** The tallest a photo card's box gets: 80% of the screen, and 680px on wide screens (SP-UX-003 UX-04). */
const PHOTO_MAX_HEIGHT = MEDIA_MAX_HEIGHT;
export function photoFrame(
  width: number | null | undefined,
  height: number | null | undefined,
): { ratio: number; clamped: boolean } {
  // No usable dimensions (an older or partial record): a calm 4:3 box, the whole photo inside.
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return { ratio: 4 / 3, clamped: true };
  return mediaFrameRatio(width / height);
}

export function PostPhoto({ post, bleed = false, overlay }: { post: Post; bleed?: boolean; overlay?: ReactNode }) {
  const media = post.media;
  const { links, retry, failed } = usePhotoLinks(post.id);
  const [open, setOpen] = useState(false);
  if (!media) return null;
  const alt = media.description ?? `Photo by ${post.author.displayName}`;
  // SP-UX-003 UX-04 (supersedes UX-35's letterbox): the photo always fills the
  // card's width. The box is sized from the stored dimensions before anything
  // loads (no layout shift), its shape held to 4:5..1.91:1 and its height to
  // min(80vh, 680px). A photo outside those bounds (a tall phone portrait, a
  // panorama) is cropped from the centre in the feed only, never stretched;
  // the original is untouched and opens whole on tap, and a cropped photo
  // shows a small expand mark saying so.
  const { ratio, clamped } = photoFrame(media.width, media.height);
  return (
    <div className={bleed ? undefined : "mt-3"}>
      <div
        className={`relative w-full overflow-hidden bg-ink-50 ${bleed ? "" : "rounded-media"}`}
        style={{ aspectRatio: String(ratio), maxHeight: PHOTO_MAX_HEIGHT }}
        data-testid="post-photo"
        data-ratio={ratio.toFixed(3)}
        data-media-frame={bleed ? undefined : "photo"}
        data-cropped={clamped ? "true" : "false"}
      >
        {links === undefined && (
          <div
            className="absolute inset-0 animate-pulse bg-ink-100"
            aria-hidden="true"
          />
        )}
        {links === null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-ink-600">
            <ImageOff className="h-6 w-6" aria-hidden="true" />
            <p>This photo couldn't load.</p>
            <button
              type="button"
              onClick={retry}
              className={buttonClass("secondary", "sm")}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
            </button>
          </div>
        )}
        {links && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`Open the photo: ${alt}`}
            className="absolute inset-0 block focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300"
          >
            <img
              src={links.feed}
              alt={alt}
              loading="lazy"
              decoding="async"
              onError={failed}
              className="h-full w-full object-cover object-center"
              width={media.width}
              height={media.height}
            />
            {clamped && (
              <span
                className="absolute bottom-2.5 right-2.5 flex size-7 items-center justify-center rounded-full bg-scrim text-on-media"
                aria-hidden="true"
                data-testid="photo-expand-hint"
              >
                <Maximize2 className="size-3.5" />
              </span>
            )}
          </button>
        )}
        {/* SP-UX-002 v1.3 S2 (ux13_post_layout): the eye, in the bottom-left corner of the picture. */}
        {overlay && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[1]" data-testid="media-overlay">
            {overlay}
          </div>
        )}
      </div>
      <Modal
        open={open && Boolean(links)}
        onClose={() => setOpen(false)}
        title="Photo"
      >
        {links && (
          <figure className="space-y-2">
            <img
              src={links.full}
              alt={alt}
              onError={failed}
              className="max-h-[75vh] w-full rounded-xl bg-ink-100 object-contain"
              width={media.width}
              height={media.height}
            />
          </figure>
        )}
      </Modal>
    </div>
  );
}

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
        Math.floor(Math.random() * 16).toString(16),
      );

// ---------------------------------------------------------------------------
// The post composer: text as before, plus one optional photo when photos are on.

export type { NewPost } from "./publishing";

/** Photo types the picker offers (HEIC and HEIF are converted in the browser, as before). */
export const PHOTO_ACCEPT = "image/*,.heic,.heif";

/**
 * Whether a chosen file is a photo or a video (BL-001). The browser's type comes
 * first; files some phones hand over without one fall back to the extension.
 * The server still checks every file itself, whatever this says.
 */
export function mediaKindOf(file: { type: string; name: string }): "photo" | "video" | null {
  const type = file.type.toLowerCase();
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("image/")) return "photo";
  const name = file.name.toLowerCase();
  if (/\.(mp4|m4v|mov|qt|webm|mkv|3gp|3g2|avi)$/.test(name)) return "video";
  if (/\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/.test(name)) return "photo";
  return null;
}

export function PostComposer({
  label,
  placeholder,
  rows = 3,
  onPost,
  background,
  variant = "inline",
  reactionTo,
  reactionComment,
  publishLabel = "Publish",
  captureFor,
  allowText = false,
}: {
  label: string;
  placeholder: string;
  rows?: number;
  /**
   * SP-PRODUCT-007 (visual first, Dec 23): every new original post has a photo or a video; the caption is optional.
   * Reactions (reactionTo) keep their written form. true only for the founder's Official posts in Control Center,
   * which have their own labelled slot and are not member posts.
   */
  allowText?: boolean;
  /** SP-PRODUCT-004 3.2 (take_capture): record the take's photo or video with the camera, this original playing alongside. */
  captureFor?: ReactionOriginal;
  /** SP-PRODUCT-004 3.1 (take_v2): "Share reaction" (formerly "Publish take") on the take screen. */
  publishLabel?: string;
  /** SP-PRODUCT-003 Package C: publish as a take on this post (Create only). */
  reactionTo?: string;
  /** SP-PRODUCT-003 Package D: the comment the take quotes (published through app_create_comment_reaction). */
  reactionComment?: string;
  /** In place: returns once the post is stored. requestId stays the same for a retry of the same post. */
  onPost?: (post: NewPost) => Promise<void>;
  /**
   * Create (publishing refinement): the members area holds the publish, so the
   * member may leave while it finishes. onLive runs only if they are still here
   * when the server confirms the post.
   */
  background?: { onLive: (postId: string) => void };
  /** "full": Create's full-screen composer (SP-DESIGN-002): close, New post and Post along the top, then the author. */
  variant?: "inline" | "full";
}) {
  // One composer whatever the switch says, so text typed while the status
  // loads is never lost; Add photo appears only while photos are on. Without a
  // photo it posts exactly as the text composer does (same rules, same request ids).
  const enabled = usePhotosEnabled();
  const videoEnabled = useVideoStatus()?.enabled === true;
  // Founder decision (Dec 27, "limit reactions to video"): a reaction is a video, so the reaction composer never offers
  // a photo (no Add photo, no photo camera, the picker takes videos only) and Share waits for a video.
  const photosHere = enabled && !reactionTo;
  return (
    <PhotoComposer
      label={label}
      placeholder={placeholder}
      rows={rows}
      onPost={onPost}
      background={background}
      photosEnabled={photosHere}
      videoEnabled={videoEnabled}
      variant={variant}
      reactionTo={reactionTo}
      reactionComment={reactionComment}
      publishLabel={publishLabel}
      captureFor={captureFor}
      allowText={allowText}
    />
  );
}

/** The universal composer's Add photo / Add video (baseline m05). */
const UNIVERSAL_ADD =
  "flex min-h-12 items-center justify-center gap-2 rounded-[14px] border border-dashed border-brand-300 bg-brand-50 text-sm font-semibold text-brand-700 disabled:opacity-60";

type PhotoDraft = { blob: Blob; preview: string; width: number; height: number; seq: number };
let photoSeq = 0;

function useVideoTask(task: VideoTask | null): VideoTaskState | null {
  return useSyncExternalStore(
    useCallback((fn: () => void) => (task ? task.subscribe(fn) : () => {}), [task]),
    () => task?.state ?? null,
    () => task?.state ?? null,
  );
}

function PhotoComposer({
  label,
  placeholder,
  rows,
  onPost,
  background,
  photosEnabled,
  videoEnabled,
  variant,
  reactionTo,
  reactionComment,
  publishLabel,
  captureFor,
  allowText,
}: {
  label: string;
  placeholder: string;
  rows: number;
  allowText: boolean;
  publishLabel: string;
  captureFor?: ReactionOriginal;
  reactionTo?: string;
  reactionComment?: string;
  onPost?: (post: NewPost) => Promise<void>;
  background?: { onLive: (postId: string) => void };
  photosEnabled: boolean;
  videoEnabled: boolean;
  variant: "inline" | "full";
}) {
  const api = useAppApi();
  const store = usePublishing();
  // Create hands the publish to the members area; anywhere else it stays here, as before.
  const held = Boolean(background && store);
  const full = variant === "full";
  // SP-UX-002 v1.3 S4, the universal composer (AC-4.1-1, AC-4.1-2; baseline m05, d05): on Create while
  // ux13_three_topics is on, Cancel / New post / Publish along the top, the format named as set automatically,
  // the photo or video above the caption. Off (or in place): exactly as before. Same pipeline, checks and limits.
  const features = useFeaturesState();
  const videoStatus = useVideoStatus();
  const threeTopics = features?.ux13ThreeTopics === true;
  // SP-PRODUCT-004 v1.1 (composer_v2): the simplified composer on Create. Same pipeline, checks, limits and attribution.
  const simple = full && features?.composerV2 === true;
  // SP-PRODUCT-007F (Porcelain, which replaces Signature in place: design_v2): Create Post opens on Photo, Video, Text
  // and Choose from library; the camera is full screen and goes straight to a full-screen preview (Retake, an optional
  // caption, Publish). The same pick(), checks, uploads and publish as before. Reactions keep their own screen.
  // Founder decision (Dec 23): with composer_v2, live_camera or design_v2 off, Create stays exactly as before.
  const porcelain = simple && features?.designV2 === true && features?.liveCamera === true && !reactionTo;
  const universal = full && threeTopics && !simple;
  const { profile } = useMyProfile();
  const textId = useId();
  // A post the member chose to edit after it couldn't be published elsewhere (from the publishing line).
  const [restored] = useState(() => (held ? store!.peekDraft() : null));
  useEffect(() => {
    if (restored) store?.clearDraft();
  }, [restored, store]);
  // One media picker (BL-001): a photo or a video, told apart from the file itself.
  const fileRef = useRef<HTMLInputElement>(null);
  // Video posts (20261213000000): one video, prepared and uploaded as soon as it is chosen.
  const [video, setVideo] = useState<VideoTask | null>(() => restored?.video ?? null);
  const videoState = useVideoTask(video);
  const withVideo = video !== null;
  // v8.3: the video's chosen Thumbnail (a JPEG of the video's shape), sent to its poster slot before the post is created.
  const [cover, setCoverState] = useState<{ blob: Blob; url: string | null } | null>(() =>
    restored?.cover && typeof URL.createObjectURL === "function" ? { blob: restored.cover, url: URL.createObjectURL(restored.cover) } : null,
  );
  const setCover = (blob: Blob | null) =>
    setCoverState((was) => {
      if (was?.url) URL.revokeObjectURL?.(was.url);
      return blob ? { blob, url: typeof URL.createObjectURL === "function" ? URL.createObjectURL(blob) : null } : null;
    });
  const videoReady = videoState?.stage === "done" && videoState.result !== null;
  const videoFailed = videoState?.stage === "failed";
  const [text, setText] = useState(() => restored?.text ?? "");
  // SP-PRODUCT-007 (visual first): while visual_first is on, an original post needs a photo or a video. Founder decision
  // B1 (Dec 23): off (or not there, as on Production), text posts work as before. A reaction always needs a video
  // (founder decision, Dec 27: reactions are videos; words alone belong in comments).
  const mediaRequired = reactionTo ? true : !allowText && features?.visualFirst === true;
  // SP-PRODUCT-004 2.7 (creator_styling): how a text post looks. Marks follow the words as the text is edited.
  // Visual first: styling was for standalone text posts only, so it is offered only where text alone can still post.
  const stylingOn = useCreatorStylingOn() && !reactionTo && !mediaRequired;
  const [style, setStyle] = useState<TextStyle>(PLAIN);
  // Splitpost v8.1: the colour skin (null: Auto) and the story, on v8 Create only, and only once the server keeps them.
  const extrasReady = usePostExtrasAvailable();
  const [postSkin, setPostSkin] = useState<PostSkinChoice>(null);
  const [story, setStory] = useState("");
  const extrasOn = extrasReady && porcelain && features?.designV3 === true;
  // SP-PRODUCT-004 B1 (mentions): suggestions for the handle being written, in this composer too.
  const textBox = useRef<HTMLTextAreaElement>(null);
  // Founder decision (Dec 14): Camera opens the live camera here (rear first for a post, front for a take); Library is separate.
  const [cameraOpen, setCameraOpen] = useState(false);
  // SP-PRODUCT-004: the camera permission request made in the Camera tap itself (see requestCamera).
  const [cameraRequest, setCameraRequest] = useState<Promise<MediaStream> | undefined>(undefined);
  // SP-PRODUCT-007F: the full-screen camera on Create, in the mode the member tapped; and where the media came from
  // (Retake reopens the camera; a chosen file is changed from the library instead).
  const [capture, setCapture] = useState<CameraKind | null>(null);
  const [source, setSource] = useState<"camera" | "library">("library");
  // Create, Capture, Publish: the camera opened by the tap on Create itself (see createCamera.ts). If it can't be used
  // as it opens, Create shows its choices with why and what to do instead (notice), never the file picker by itself.
  const [auto, setAuto] = useState(false);
  const [notice, setNotice] = useState<{ problem: CameraProblem; kind: CameraKind } | null>(null);
  const [textCaret, setTextCaret] = useState<number | null>(null);
  const topics = useTopicList();
  const labelOptions = usePostLabelOptions();
  const [category, setCategory] = useState<PostCategory>(() =>
    restored ? { topic: restored.topic, labels: restored.labels } : NO_CATEGORY,
  );
  const topic = category.topic;
  const [photo, setPhoto] = useState<PhotoDraft | null>(() => {
    const p = restored?.photo;
    if (!p || typeof URL.createObjectURL !== "function") return null;
    return { ...p, preview: URL.createObjectURL(p.blob), seq: ++photoSeq };
  });
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The publish on its way (or the one that just failed, kept for Try again).
  const [job, setJob] = useState<PublishJob | null>(null);
  const snap = useJob(job);
  const publishing = snap !== null && isActive(snap.phase);
  const sending = useRef(false);
  // The stored upload for the current photo: reused on retry, so it is uploaded once.
  const uploaded = useRef<string | null>(null);
  // One request id per post (text + media): reused on retry, new once it changes or succeeds.
  const request = useRef<{ key: string; id: string } | null>(null);
  const length = [...text.trim()].length;
  // SP-PRODUCT-004: leaving Create asks first only when there is work to lose.
  const storyLength = [...story.trim()].length;
  const dirty = length > 0 || photo !== null || video !== null || storyLength > 0;
  const over = length > LIMITS.post;
  const busy = reading || publishing;
  const createSignal = useCreateCameraSignal();
  useEffect(() => {
    if (!porcelain) return;
    // Quick Picks: a photo or video chosen from Library on the Create sheet opens straight on its preview.
    const chosen = takeCreateFile();
    if (chosen) {
      if (photo || video || reading || publishing) return;
      setNotice(null);
      setSource("library");
      pick(chosen);
      return;
    }
    const t = takeCreateCamera();
    if (!t) return;
    // Media already here, or a publish on its way: Create stays as it is.
    if (photo || video || reading || publishing) return releaseCreateCamera(t);
    if (t.unsupported) {
      setNotice({ problem: t.unsupported, kind: t.kind });
      return;
    }
    setNotice(null);
    setCameraRequest(t.request);
    setCapture(t.kind);
    setAuto(true);
    // Once per tap on Create (and once the switches are read); the rest is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porcelain, createSignal]);
  // One publish at a time from Create: another post may be drafted meanwhile, and posted once the first is live.
  const otherPublishing = held && store!.entries.some((e) => e.job !== job && isActive(e.job.snapshot.phase));
  const cannotPost =
    busy ||
    otherPublishing ||
    over ||
    // In place, a video must be ready first (as before); on Create it can still be on its way.
    (withVideo && (held ? videoFailed : !videoReady)) ||
    (length === 0 && !photo && !withVideo) ||
    (mediaRequired && !photo && !withVideo) ||
    storyLength > STORY_LIMIT;

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.preview);
    },
    [photo],
  );

  // Leaving the composer: a video that was never posted stops (as before); a publish
  // on its way carries on in the members area, and its line appears under the header.
  const live = useRef({ video, job, store });
  live.current = { video, job, store };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // After this turn, so a remount (React's development checks) keeps everything.
      setTimeout(() => {
        if (mounted.current) return;
        const { video: v, job: j, store: s } = live.current;
        const carried = j && isActive(j.snapshot.phase) && j.input.video === v;
        if (v && !carried) v.abort();
        if (j && s) {
          if (isActive(j.snapshot.phase)) s.attach(j, false);
          else s.dismiss(j);
        }
      }, 0);
    };
  }, []);

  // The outcome, once the server has answered.
  useEffect(() => {
    if (!job || !snap) return;
    if (snap.phase === "failed") {
      sending.current = false;
      uploaded.current = job.input.photo?.uploadId ?? null;
      return;
    }
    if (snap.phase !== "live") return;
    sending.current = false;
    request.current = null;
    uploaded.current = null;
    setText("");
    setStyle(PLAIN);
    setPostSkin(null);
    setStory("");
    setCategory(NO_CATEGORY);
    setPhoto(null);
    setVideo(null);
    setCover(null);
    setJob(null);
    if (held) {
      store!.dismiss(job);
      if (snap.postId) background!.onLive(snap.postId);
    }
  }, [job, snap, held, store, background]);

  function dropJob() {
    if (job && store && !isActive(job.snapshot.phase)) store.dismiss(job);
    setJob(null);
  }

  // Routes the chosen file: a video goes through the video pipeline, a photo through
  // the photo one. Both keep every existing check, limit and server verification.
  function pick(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setError(null);
    dropJob();
    const kind = mediaKindOf(file);
    if (kind === "video") {
      if (!videoEnabled) return setError(new AppApiError("videos_unavailable"));
      removePhoto();
      video?.abort();
      setCover(null);
      const task = new VideoTask(api, file, "post");
      setVideo(task);
      void task.start().catch(() => undefined);
      return;
    }
    if (kind === "photo") {
      if (reactionTo) return setError(new AppApiError("reaction_video_only"));
      if (!photosEnabled) return setError(new AppApiError("photos_unavailable"));
      void choose(file);
      return;
    }
    setError(new AppApiError("media_unsupported"));
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReading(true);
    try {
      const next = await preparePhoto(file);
      setPhoto({ ...next, seq: ++photoSeq });
      uploaded.current = null;
    } catch (e) {
      setError(e);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // The caption is kept when the photo is changed or removed.
  function removePhoto() {
    setPhoto(null);
    uploaded.current = null;
    dropJob();
  }
  function removeVideo() {
    video?.abort();
    setVideo(null);
    setCover(null);
    dropJob();
  }

  // Founder decision (Dec 28, 2026): on Create (design_v3) a post needs a topic, so Discover knows where it belongs. Post
  // stays tappable and asks for it (askTopic) rather than sitting greyed out with no reason. Never for a reaction (it
  // follows its original), and never when the topics couldn't be read: nobody is kept from posting by a failed read.
  const topicPicked = topic !== "" || category.labels.subject !== null || category.labels.topics.length > 0;
  const topicMissing = porcelain && features?.designV3 === true && Boolean(topics && topics.length > 0) && !topicPicked;
  const [topicAsks, setTopicAsks] = useState(0);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (sending.current || cannotPost) return;
    if (topicMissing) {
      setTopicAsks((n) => n + 1);
      return;
    }
    setTopicAsks(0);
    sending.current = true;
    setError(null);
    const key = `${text}\u0000${photo?.seq ?? ""}\u0000${video?.id ?? ""}\u0000${reactionTo ?? ""}\u0000${reactionComment ?? ""}`;
    if (!request.current || request.current.key !== key) request.current = { key, id: newRequestId() };
    const input: PublishInput = {
      text,
      topic: topic || undefined,
      labels: hasLabels(category.labels) ? category.labels : undefined,
      requestId: request.current.id,
      photo: photo ? { blob: photo.blob, uploadId: uploaded.current } : undefined,
      video: video ?? undefined,
      ...(video && cover ? { cover: cover.blob } : {}),
      ...(reactionTo ? { reactionTo } : {}),
      ...(reactionTo && reactionComment ? { reactionComment } : {}),
      ...(stylingOn && !photo && !video && !isPlain(style) ? { style: fitMarks(style, text) } : {}),
      ...(extrasOn && (postSkin || story.trim()) ? { extras: { skin: postSkin, story: story.trim() || null } } : {}),
    };
    if (job && store) store.dismiss(job);
    if (held) {
      setJob(store!.start(input, { photoSize: photo ? { width: photo.width, height: photo.height } : null }));
      return;
    }
    const next = new PublishJob(input, {
      uploadPhoto: (b) => api.uploadPhoto(b),
      uploadCover: (id, jpeg) => api.uploadVideoPoster(id, jpeg),
      create: (p) => (onPost ? onPost(p) : createMemberPost(api, p).then(() => undefined)),
    });
    setJob(next);
    void next.start();
  }

  // One file input for both (BL-001); each button narrows what the device offers,
  // and the chosen file is still told apart from the file itself (pick).
  const mediaAccept = [photosEnabled ? PHOTO_ACCEPT : "", videoEnabled ? VIDEO_ACCEPT : ""].filter(Boolean).join(",");
  function openPicker(kind: "photo" | "video" | "any") {
    const input = fileRef.current;
    if (!input) return;
    input.accept = kind === "photo" ? PHOTO_ACCEPT : kind === "video" ? VIDEO_ACCEPT : mediaAccept;
    input.click();
  }

  const failed = snap?.phase === "failed" ? snap : null;
  // SP-PRODUCT-007 (visual first): why Publish waits, said once, while no photo or video is attached.
  const mediaOff = !photosEnabled && !videoEnabled;
  const needsMedia = mediaRequired && !photo && !withVideo && !reading && !publishing && (
    <p className="text-meta leading-snug text-ink-600" data-testid="composer-needs-media">
      {reactionTo
        ? videoEnabled
          ? "A reaction is a video. Add a video to share it; the caption is optional."
          : "A reaction is a video, and adding videos is paused right now. To share a few words, comment on the post."
        : mediaOff
          ? "Posting needs a photo or video, and adding them is paused right now."
          : "Add a photo or video to post. The caption is optional."}
    </p>
  );
  // The photo or video being added: above the caption in the universal composer, below it otherwise.
  const mediaFirst = (
    <>
      {cameraOpen && features?.liveCamera === true && !photo && !withVideo && !publishing && (
        <div data-composer-section="camera">
          <LiveCamera
            photos={photosEnabled}
            videos={videoEnabled}
            facing={reactionTo ? "user" : "environment"}
            original={captureFor}
            onFile={(file) => pick(file)}
            onClose={() => {
              setCameraOpen(false);
              setCameraRequest(undefined);
            }}
            name={reactionTo ? "take" : "post"}
            request={cameraRequest}
          />
        </div>
      )}
      {captureFor && !cameraOpen && !photo && !withVideo && !publishing && (
        <div data-composer-section="capture">
          <TakeCapture original={captureFor} photos={photosEnabled} videos={videoEnabled} onFile={pick} disabled={busy} />
        </div>
      )}
      {video && videoState && (
        <div className={clsx(porcelain && "space-y-2")} data-composer-section="media">
          {porcelain && <ReviewVideo file={video.file} poster={cover?.url ?? null} />}
          <VideoDraft
            task={video}
            state={videoState}
            // Once Publish is pressed, the publishing status below speaks for the video.
            quiet={publishing}
            onCancel={() => video.abort()}
            onRetry={() => void video.start().catch(() => undefined)}
            onRemove={removeVideo}
          />
        </div>
      )}
      {photo && (
        <div className="space-y-2" data-testid="photo-attachment" data-composer-section="media">
          <div className={clsx("overflow-hidden rounded-2xl bg-ink-100 motion-safe:transition-opacity motion-safe:duration-200", publishing && "opacity-80")}>
            <img
              src={photo.preview}
              alt="The photo you're adding"
              className={clsx("w-full object-contain", porcelain ? "max-h-[min(48dvh,440px)]" : "max-h-80")}
              data-testid="review-photo"
            />
          </div>
          {/* Porcelain: Retake (or Change) and Close in the review layer stand in for these. */}
          {!porcelain && <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openPicker("any")}
              disabled={busy}
              className={clsx(buttonClass("secondary", "sm"), "h-11")}
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" /> Change photo
            </button>
            <button
              type="button"
              onClick={removePhoto}
              disabled={busy}
              className={clsx(buttonClass("secondary", "sm"), "h-11")}
            >
              <X className="h-4 w-4" aria-hidden="true" /> Remove photo
            </button>
          </div>}
        </div>
      )}
    </>
  );
  const mentionEnd = textCaret ?? text.length;
  const typingMention = features?.mentions === true && !publishing ? activeMention(text, mentionEnd) : null;
  function chooseMention(username: string) {
    const next = insertMention(text, mentionEnd, username);
    if (!next) return;
    setText(next.text);
    if (stylingOn) setStyle((s) => fitMarks(shiftMarks(s, text, next.text), next.text));
    setTextCaret(next.caret);
    requestAnimationFrame(() => {
      textBox.current?.focus();
      textBox.current?.setSelectionRange?.(next.caret, next.caret);
    });
  }
  const hasTopics = Boolean(topics && topics.length > 0);
  if (simple)
    return (
      <SimpleComposer
        submit={submit}
        publishLabel={reactionTo ? publishLabel : "Post"}
        mentionsOn={features?.mentions === true}
        title={reactionTo ? "Your reaction" : "Create post"}
        placeholder={reactionTo ? "What do you want to add?" : "What would you like to share?"}
        label={label}
        profile={profile}
        text={text}
        setText={(v) => {
          setText(v);
          if (stylingOn) setStyle((s) => fitMarks(shiftMarks(s, text, v), v));
          if (failed) dropJob();
        }}
        styling={stylingOn && photo === null && !withVideo ? { style, setStyle } : null}
        extras={extrasOn ? { skin: postSkin, setSkin: setPostSkin, story, setStory } : null}
        length={length}
        over={over}
        dirty={dirty}
        publishing={publishing}
        busy={busy}
        cannotPost={cannotPost}
        textAllowed={!mediaRequired}
        videoOnly={Boolean(reactionTo)}
        media={mediaFirst}
        hasMedia={photo !== null || withVideo}
        reading={reading}
        photosEnabled={photosEnabled}
        videoEnabled={videoEnabled}
        mediaAccept={mediaAccept}
        fileRef={fileRef}
        pick={pick}
        openLibrary={() => {
          setCameraOpen(false);
          openPicker("any");
        }}
        openCamera={() => {
          if (!cameraOpen && features?.liveCamera === true)
            setCameraRequest(requestCamera(firstKind(photosEnabled, videoEnabled), reactionTo ? "user" : "environment") ?? undefined);
          setCameraOpen(true);
        }}
        cameraOpen={cameraOpen}
        cameraOn={features?.liveCamera === true}
        videoMaxSeconds={videoStatus?.maxSeconds ?? null}
        porcelain={
          porcelain
            ? {
                capture,
                photoCamera: features?.liveCamera === true && photosEnabled,
                videoCamera: features?.liveCamera === true && videoEnabled,
                request: cameraRequest,
                openCapture: (k) => {
                  // Asked inside the member's own tap, so the browser shows its prompt reliably (see requestCamera).
                  setCameraRequest(requestCamera(k, "environment") ?? undefined);
                  setCapture(k);
                  setAuto(false);
                  setNotice(null);
                },
                closeCapture: () => {
                  setCapture(null);
                  setCameraRequest(undefined);
                  setAuto(false);
                },
                captured: (file) => {
                  setCapture(null);
                  setCameraRequest(undefined);
                  setAuto(false);
                  setNotice(null);
                  setSource("camera");
                  pick(file);
                },
                fromLibrary: (file) => {
                  if (file) {
                    setSource("library");
                    setNotice(null);
                  }
                  pick(file);
                },
                auto,
                notice,
                unavailable: (problem) => {
                  setNotice({ problem, kind: capture ?? "photo" });
                  setCapture(null);
                  setCameraRequest(undefined);
                  setAuto(false);
                },
                clearNotice: () => setNotice(null),
                source,
                mediaKind: photo || reading ? "photo" : withVideo ? "video" : null,
                previewSrc: photo?.preview ?? null,
                videoFile: video?.file ?? null,
                videoSize: videoState?.result ? { width: videoState.result.prepared.output.width, height: videoState.result.prepared.output.height } : null,
                cover: video ? { url: cover?.url ?? null, chosen: cover !== null, set: setCover } : null,
                discard: () => {
                  if (photo) removePhoto();
                  if (video) removeVideo();
                },
              }
            : null
        }
        topicPicker={
          hasTopics ? <SubjectPicker value={category} onChange={setCategory} topics={topics!} options={labelOptions} startOpen={topicAsks > 0 && topicMissing} /> : null
        }
        topicAsks={topicMissing ? topicAsks : 0}
        topicChosen={topicPicked || (!(porcelain && features?.designV3 === true) && hasLabels(category.labels))}
        topicLabel={topics?.find((t) => t.slug === category.topic)?.label ?? null}
        status={
          <>
            {snap && snap.phase !== "live" && (
              <PublishingStatus snap={snap} onRetry={() => submit({ preventDefault() {} } as FormEvent)} canRetry={!cannotPost} />
            )}
            {otherPublishing && !publishing && (
              <p role="status" className="text-meta leading-snug text-ink-600" data-testid="other-publishing">
                Your other post is still publishing. You can post this one as soon as it's live.
              </p>
            )}
            {error !== null && <ErrorNote error={error} />}
            {needsMedia}
          </>
        }
      />
    );
  // SP-UX-003 UX-02: identity, text, Add photo / Add video, the media, the topic
  // section, then Publish, last in reading and Tab order with its progress beside it.
  return (
    <form onSubmit={submit} className="space-y-4" noValidate aria-busy={publishing || undefined} data-testid="post-composer">
      {universal && (
        <>
          <div className="-mx-1 flex items-center justify-between gap-3 border-b border-hairline pb-2" data-testid="composer-bar">
            <LeaveComposer dirty={dirty && !publishing} className="flex min-h-11 items-center px-2.5 text-body font-semibold text-ink-700">
              Cancel
            </LeaveComposer>
            <h1 className="font-display text-subhead font-extrabold text-brand-900">{reactionTo ? "Your reaction" : "New post"}</h1>
            <button
              type="submit"
              aria-disabled={cannotPost || undefined}
              className={clsx("min-h-[38px] rounded-full px-[18px] text-sm font-semibold", cannotPost ? "bg-brand-100 text-brand-400" : "bg-brand-600 text-paper")}
            >
              {publishing ? (reactionTo ? "Sharing…" : "Publishing…") : publishLabel}
            </button>
          </div>
          <div className="flex items-center gap-2.5" data-composer-section="identity">
            <PictureAvatar id={profile.id} name={profile.displayName} size={40} />
            <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
              <p className="truncate text-body font-semibold text-ink-900">{profile.displayName}</p>
              <p className="text-caption font-medium text-sp-secondary-text" data-testid="composer-format">
                {photo ? "Photo post" : withVideo ? "Video post" : "Text post"} · set automatically
              </p>
            </div>
          </div>
        </>
      )}
      {full && !universal && (
        <>
          <div className="-mx-1 flex items-center gap-3" data-testid="composer-bar">
            <LeaveComposer dirty={dirty && !publishing} ariaLabel="Close" className="grid h-11 w-11 place-items-center rounded-full bg-white text-ink-800 ring-1 ring-ink-100 hover:bg-ink-50">
              <X className="h-5 w-5" aria-hidden="true" />
            </LeaveComposer>
            <h1 className="font-display text-title font-extrabold text-ink-900">{reactionTo ? "Your reaction" : "New post"}</h1>
          </div>
          <div className="flex items-center gap-3 pt-1" data-composer-section="identity">
            <PictureAvatar id={profile.id} name={profile.displayName} size={44} />
            <div className="min-w-0 leading-tight">
              <p className="truncate font-semibold text-ink-900">{profile.displayName}</p>
              <p className="flex items-center gap-1 text-meta text-ink-600">
                <Users className="h-3.5 w-3.5" aria-hidden="true" /> Available to all your followers
              </p>
            </div>
          </div>
        </>
      )}
      {universal && mediaFirst}
      {/* The text field is always this one element, so nothing typed is lost when a photo or video is added. */}
      <div className="space-y-1" data-composer-section="text">
        <label htmlFor={textId} className="sr-only">
          {universal ? (photo || withVideo ? "Caption" : "Post text") : label}
        </label>
        <textarea
          id={textId}
          value={text}
          ref={textBox}
          onChange={(e) => {
            setText(e.target.value);
            setTextCaret(e.target.selectionStart ?? null);
            if (failed) dropJob();
          }}
          onSelect={(e) => setTextCaret(e.currentTarget.selectionStart ?? null)}
          readOnly={publishing}
          rows={rows}
          placeholder={universal ? (photo || withVideo ? "Write a caption" : "What would you like to share?") : placeholder}
          className={
            full
              ? "block w-full resize-y rounded-2xl border border-ink-200 bg-white px-4 py-3 text-subhead leading-relaxed text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-300 focus:ring-2 focus:ring-brand-100"
              : "block w-full resize-y rounded-2xl border border-ink-200 bg-white px-4 py-3 text-body leading-relaxed text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          }
        />
        {typingMention !== null && <MentionSuggestions query={typingMention} onChoose={chooseMention} />}
        <p className="text-right">
          <span
            className={clsx(
              "text-meta tabular-nums",
              over ? "font-semibold text-danger" : "text-ink-500",
            )}
            aria-live="polite"
          >
            {length}/{LIMITS.post}
          </span>
        </p>
      </div>
      {(photosEnabled || videoEnabled) && (
        <input
          ref={fileRef}
          type="file"
          accept={mediaAccept}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => pick(e.target.files?.[0])}
          data-testid="media-input"
        />
      )}
      {(photosEnabled || videoEnabled) && !photo && !withVideo && (
        <div className="grid grid-cols-2 gap-2" data-composer-section="media-actions">
          {photosEnabled && (
            <button
              type="button"
              onClick={() => openPicker("photo")}
              disabled={busy}
              className={universal ? clsx(UNIVERSAL_ADD, !videoEnabled && "col-span-2") : clsx(buttonClass("secondary", "sm"), "h-12 justify-center", !videoEnabled && "col-span-2")}
            >
              <ImagePlus className="h-5 w-5" aria-hidden="true" /> Add photo
            </button>
          )}
          {videoEnabled && (
            <button
              type="button"
              onClick={() => openPicker("video")}
              disabled={busy}
              className={universal ? clsx(UNIVERSAL_ADD, !photosEnabled && "col-span-2") : clsx(buttonClass("secondary", "sm"), "h-12 justify-center", !photosEnabled && "col-span-2")}
            >
              <Video className="h-5 w-5" aria-hidden="true" /> Add video
            </button>
          )}
        </div>
      )}
      {!universal && mediaFirst}
      {(photo || withVideo) && (
        <p className="text-meta leading-snug text-ink-500" data-testid="media-backup-note">
          Keep your original. During the pilot, Splitpost does not keep a separate backup of photos and videos.
        </p>
      )}
      {reading && <Spinner label="Getting your photo ready…" />}
      {hasTopics && (
        <div className={clsx("space-y-2", full && "border-t border-hairline pt-4")} data-composer-section="topic">
          <SubjectPicker
            value={category}
            onChange={setCategory}
            topics={topics!}
            options={labelOptions}
          />
        </div>
      )}
      {/* Publishing, right beside the action that started it. */}
      {snap && snap.phase !== "live" && (
        <PublishingStatus
          snap={snap}
          onRetry={() => submit({ preventDefault() {} } as FormEvent)}
          canRetry={!cannotPost}
        />
      )}
      {otherPublishing && !publishing && (
        <p role="status" className="text-meta leading-snug text-ink-600" data-testid="other-publishing">
          Your other post is still publishing. You can post this one as soon as it's live.
        </p>
      )}
      {error !== null && <ErrorNote error={error} />}
      {needsMedia}
      {universal && (
        <div className="flex items-start gap-2 rounded-[14px] bg-ink-50 px-3 py-2.5 text-caption leading-normal text-ink-600" data-testid="composer-limits">
          <ShieldCheck className="mt-px size-4 flex-none" aria-hidden="true" />
          <span>Photos up to 25 MB, videos up to 5 minutes. Every post goes through the same checks as today before it's published.</span>
        </div>
      )}
      {!universal && <div className={clsx(!full && "flex justify-end")} data-composer-section="publish">
        <button
          type="submit"
          disabled={cannotPost}
          className={full ? clsx(buttonClass("primary"), "h-12 w-full justify-center text-body") : buttonClass("primary", "sm")}
        >
          {publishing ? (reactionTo ? "Sharing…" : "Publishing…") : publishLabel}
        </button>
      </div>}
    </form>
  );
}

/**
 * SP-PRODUCT-004 v1.1 (composer_v2): the simplified composer on Create. Cancel and the title along the top; the
 * member's name and picture; the photo or video; the text, opening on "What's on your mind?" and growing as it is
 * written; a compact topic chip that opens the topic picker in place only when wanted; and Camera, Library, @ and
 * Publish in one bar kept above the keyboard. It is only a layout: the same publish (PhotoComposer's submit), the same
 * media pipeline and limits, the same topic picker and the same take attribution.
 */
function SimpleComposer(p: {
  submit: (e: FormEvent) => void;
  publishLabel: string;
  mentionsOn: boolean;
  title: string;
  placeholder: string;
  label: string;
  profile: { id: string; displayName: string };
  text: string;
  setText: (v: string) => void;
  length: number;
  over: boolean;
  dirty: boolean;
  publishing: boolean;
  busy: boolean;
  cannotPost: boolean;
  /** Text alone can be posted (visual_first off, founder decision B1): Create offers Text among its choices again. */
  textAllowed: boolean;
  /** A reaction: videos only (founder decision, Dec 27), so Camera and Library say video. */
  videoOnly?: boolean;
  media: React.ReactNode;
  hasMedia: boolean;
  reading: boolean;
  photosEnabled: boolean;
  videoEnabled: boolean;
  mediaAccept: string;
  fileRef: React.RefObject<HTMLInputElement | null>;
  pick: (file: File | undefined) => void;
  openLibrary: () => void;
  /** Opens the live camera in the composer: never a file picker or the library. */
  openCamera: () => void;
  cameraOpen: boolean;
  /** live_camera: false hides Camera (Library stays). */
  cameraOn: boolean;
  topicPicker: React.ReactNode;
  topicChosen: boolean;
  /** Times Post was tapped with no topic (0: not asked, or one is chosen): the picker opens and says why. */
  topicAsks: number;
  topicLabel: string | null;
  status: React.ReactNode;
  styling: { style: TextStyle; setStyle: (s: TextStyle) => void } | null;
  /** Splitpost v8.1: the colour skin and the story (v8 Create, the migration applied); null hides both. */
  extras?: { skin: PostSkinChoice; setSkin: (s: PostSkinChoice) => void; story: string; setStory: (s: string) => void } | null;
  /** SP-PRODUCT-007F: Porcelain Create (design_v2, not a reaction); null keeps the composer as it was. */
  porcelain?: PorcelainCreate | null;
  /** v8 (design_v3): the server's video limit for the Video tile's line (app_video_status max_seconds). */
  videoMaxSeconds?: number | null;
}) {
  const textId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [topicOpen, setTopicOpen] = useState(false);
  // Post was tapped with no topic: open the picker, bring it into view, and move there.
  useEffect(() => {
    if (p.topicAsks === 0) return;
    setTopicOpen(true);
    const t = setTimeout(() => {
      const ask = document.querySelector<HTMLElement>('[data-testid="composer-topic-ask"]');
      ask?.scrollIntoView?.({ block: "center" });
      ask?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(t);
  }, [p.topicAsks]);
  const [styleOpen, setStyleOpen] = useState(false);
  const [caret, setCaret] = useState<number | null>(null);
  const inset = useKeyboardInset();
  const mediaOn = p.photosEnabled || p.videoEnabled;
  // Premium redesign, PR B (design_v3): Create's look only (designV3.css): the media first, then the caption and topics.
  const v3 = useDesignV3On();
  // The text grows with what is written (no inner scroll bar), from three lines.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
    // SP-PRODUCT-007F: and again when Create switches between its page and the full-screen preview (a new text box).
  }, [p.text, Boolean(p.porcelain) && (p.hasMedia || p.reading)]);
  // "@" at the cursor (with a space before it when it would join a word), then back to writing.
  function mention() {
    const el = textRef.current;
    const start = el?.selectionStart ?? p.text.length;
    const end = el?.selectionEnd ?? start;
    const before = p.text.slice(0, start);
    const add = before.length > 0 && !/\s$/.test(before) ? " @" : "@";
    const next = before + add + p.text.slice(end);
    const at = start + add.length;
    p.setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange?.(at, at);
    });
  }
  // SP-PRODUCT-004 B1 (mentions): the handle being written just before the cursor, and putting a chosen one in its place.
  const end = caret ?? p.text.length;
  const typing = p.mentionsOn && !p.publishing ? activeMention(p.text, end) : null;
  function choose(username: string) {
    const next = insertMention(p.text, end, username);
    if (!next) return;
    p.setText(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.setSelectionRange?.(next.caret, next.caret);
    });
  }
  const near = p.length >= Math.floor(LIMITS.post * 0.9);
  // Founder decision (Dec 17, real-device acceptance): every tool is one small round button with a short label, in a
  // single row kept above the keyboard, so the page stays clear for writing. Each button's name starts with its
  // visible label (WCAG 2.5.3).
  const actions: Array<{
    id: string;
    Icon: typeof Camera;
    short: string;
    name: string;
    onClick: () => void;
    disabled: boolean;
    pressed?: boolean;
    testId: string;
  }> = [
    ...(mediaOn && p.cameraOn && !p.porcelain
      ? [{ id: "camera", Icon: Camera, short: "Camera", name: p.videoOnly ? "Camera: record a video" : "Camera: take a photo or record a video", onClick: p.openCamera, disabled: p.busy || p.hasMedia, pressed: p.cameraOpen, testId: "composer-camera" }]
      : []),
    ...(mediaOn && !p.porcelain
      ? [{ id: "library", Icon: Images, short: "Library", name: p.videoOnly ? "Library: upload a video" : "Library: upload a photo or video", onClick: p.openLibrary, disabled: p.busy || p.hasMedia, testId: "composer-library" }]
      : []),
    { id: "mention", Icon: AtSign, short: "Mention", name: "Mention someone", onClick: mention, disabled: p.publishing, testId: "composer-mention" },
    ...(p.styling
      ? [{ id: "style", Icon: Type, short: "Style", name: "Style text", onClick: () => setStyleOpen((o) => !o), disabled: p.publishing, pressed: styleOpen, testId: "composer-style" }]
      : []),
    ...(p.topicPicker
      ? [{ id: "topic", Icon: Hash, short: "Topic", name: p.topicChosen ? "Topic: change your topic" : "Topic: add a topic", onClick: () => setTopicOpen((o) => !o), disabled: p.publishing, pressed: topicOpen, testId: "composer-topic" }]
      : []),
  ];
  const pc = p.porcelain ?? null;
  // v8 (design_v3): Create says Post, at the top right (the prototype's word; the same submit).
  const v8 = v3 && !!pc;
  const publishWord = v8 ? (p.publishing ? "Posting…" : "Post") : pc ? (p.publishing ? "Publishing…" : "Publish") : p.publishing ? "Posting…" : p.publishLabel;
  const fileInput = mediaOn && (
    <input
      ref={p.fileRef}
      type="file"
      accept={p.mediaAccept}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => (pc ? pc.fromLibrary(e.target.files?.[0]) : p.pick(e.target.files?.[0]))}
      data-testid="media-input"
    />
  );
  const textField = (
    <div data-composer-section="text">
      <label htmlFor={textId} className="sr-only">
        {p.hasMedia ? "Caption" : p.label}
      </label>
      <textarea
        id={textId}
        ref={textRef}
        value={p.text}
        onChange={(e) => {
          p.setText(e.target.value);
          setCaret(e.target.selectionStart ?? null);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? null)}
        readOnly={p.publishing}
        rows={pc && p.hasMedia ? 2 : 3}
        placeholder={p.hasMedia ? (pc ? "Add a caption (optional)" : "Write a caption") : p.placeholder}
        className={clsx(
          "block w-full resize-none overflow-hidden bg-transparent px-1 py-1 leading-relaxed text-ink-900 outline-none placeholder:text-ink-400",
          pc && p.hasMedia ? "min-h-16 rounded-2xl border border-ink-200 bg-card px-3 py-2 text-body" : "min-h-24 text-subhead",
        )}
        data-testid="composer-text"
      />
      {typing !== null && <MentionSuggestions query={typing} onChoose={choose} />}
      {(near || p.over) && (
        <p className="text-right">
          <span className={clsx("text-meta tabular-nums", p.over ? "font-semibold text-danger" : "text-ink-500")} aria-live="polite" data-testid="composer-count">
            {p.length}/{LIMITS.post}
          </span>
        </p>
      )}
    </div>
  );
  const topicSection = p.topicPicker && (p.topicChosen || topicOpen) && (
    <div data-composer-section="topic">
      {p.topicChosen && (
        <button
          type="button"
          onClick={() => setTopicOpen((o) => !o)}
          aria-expanded={topicOpen}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-meta font-semibold text-brand-700"
          data-testid="composer-topic-chip"
        >
          <Tag className="size-4" aria-hidden="true" />
          {p.topicLabel ?? "Topics added"}
        </button>
      )}
      {topicOpen && (
        <div className={clsx("space-y-2", p.topicChosen && "mt-3")} data-testid="composer-topic-panel">
          {p.topicAsks > 0 && <TopicAsk />}
          {p.topicPicker}
        </div>
      )}
    </div>
  );
  const backupNote = p.hasMedia && (
    <p className="text-meta leading-snug text-ink-500" data-testid="media-backup-note">
      Keep your original. During the pilot, Splitpost does not keep a separate backup of photos and videos.
    </p>
  );
  // SP-PRODUCT-007F: with a photo or video (or one being got ready), Create is its full-screen preview.
  if (pc && (p.hasMedia || p.reading))
    return (
      <ReviewLayer
        p={p}
        pc={pc}
        publishWord={publishWord}
        textField={textField}
        topicSection={topicSection}
        backupNote={backupNote}
        fileInput={fileInput}
        inset={inset}
        topicOpen={topicOpen}
        toggleTopic={() => setTopicOpen((o) => !o)}
        mention={mention}
        focusText={() => requestAnimationFrame(() => textRef.current?.focus())}
      />
    );
  const cameraNotice = pc?.notice && (
    <CameraNotice
      problem={pc.notice.problem}
      kind={pc.notice.kind}
      onRetry={() => pc.openCapture(pc.notice!.kind)}
      onLibrary={mediaOn ? p.openLibrary : undefined}
    />
  );
  // Quick Picks (founder amendment, Dec 23): Library, Photo and Video, each one tap. Text only while text alone can
  // post (visual_first off, founder decision B1): it goes to the text box, as Create's Text choice did before.
  const modes = pc && v8 ? (
    <V8QuickPicks
      offered={{ library: mediaOn, photo: pc.photoCamera, video: pc.videoCamera, text: p.textAllowed }}
      busy={p.busy}
      testId="create-modes"
      sub={false}
      maxSeconds={p.videoMaxSeconds}
      onPick={(k) => (k === "library" ? p.openLibrary() : k === "text" ? textRef.current?.focus() : pc.openCapture(k))}
    />
  ) : pc && (
    <QuickPickTiles
      offered={{ library: mediaOn, photo: pc.photoCamera, video: pc.videoCamera, text: p.textAllowed }}
      busy={p.busy}
      testId="create-modes"
      onPick={(k) => (k === "library" ? p.openLibrary() : k === "text" ? textRef.current?.focus() : pc.openCapture(k))}
    />
  );
  return (
    <form onSubmit={p.submit} className="space-y-3" noValidate aria-busy={p.publishing || undefined} data-testid="post-composer" data-variant="simple" data-layout={pc ? "create" : undefined} data-design={v8 ? "v8" : v3 ? "v3" : undefined} data-v8-compose={v8 ? "" : undefined} inert={pc?.capture ? true : undefined}>
      {v8 ? (
        <div className="v8c-bar" data-testid="composer-bar">
          <LeaveComposer dirty={p.dirty && !p.publishing} ariaLabel="Close" className="v8c-back">
            <X className="size-6" strokeWidth={2} aria-hidden="true" />
          </LeaveComposer>
          <h1>New post</h1>
          <button type="submit" disabled={p.cannotPost} className="v8c-post" data-testid="composer-publish">
            {publishWord}
          </button>
        </div>
      ) : (
      <div className="-mx-1 flex items-center justify-between gap-3" data-testid="composer-bar">
        <LeaveComposer dirty={p.dirty && !p.publishing} ariaLabel={pc ? "Close" : undefined} className={pc ? "grid size-11 place-items-center rounded-full text-ink-800" : "flex min-h-11 items-center px-2.5 text-body font-semibold text-ink-700"}>
          {pc ? <X className="size-6" aria-hidden="true" /> : "Cancel"}
        </LeaveComposer>
        {pc ? (
          <div className="mr-auto min-w-0 leading-tight">
            <h1 className="font-display text-title font-extrabold text-ink-900">Create</h1>
            <p className="text-caption text-ink-600">Start a new post</p>
          </div>
        ) : (
          <h1 className="font-display text-subhead font-extrabold text-ink-900">{p.title}</h1>
        )}
        {/* Founder decision (Dec 17): Post sits at the top right, always in reach without scrolling to the tools. */}
        <button
          type="submit"
          disabled={p.cannotPost}
          className={clsx(buttonClass("primary", "sm"), "h-10 min-w-[68px] rounded-full px-4")}
          data-testid="composer-publish"
        >
          {publishWord}
        </button>
      </div>
      )}
      {/* Publishing shows right under Post, where the member just tapped (founder report, Dec 17: below the photo it was off screen). */}
      {p.status}
      {cameraNotice}
      {modes}
      {!v8 && <div className="flex items-center gap-2.5" data-composer-section="identity">
        <PictureAvatar id={p.profile.id} name={p.profile.displayName} size={40} />
        <p className="min-w-0 truncate text-body font-semibold text-ink-900">{p.profile.displayName}</p>
      </div>}
      {p.media}
      {p.reading && <Spinner label="Getting your photo ready…" />}
      {v8 ? (
        <div className="v8c-card" style={personStyle(p.profile.id)}>
          {textField}
        </div>
      ) : (
        textField
      )}
      {/* The chosen topic shows as a small chip beneath the text (a tap changes it); Topic in the row opens the picker. */}
      {topicSection}
      {/* Splitpost v8.1: the post's colour and its story (v8 Create, once the server keeps them). */}
      {v8 && p.extras && (
        <>
          <V8SkinPicker value={p.extras.skin} onChange={p.extras.setSkin} caption={p.text} disabled={p.publishing} />
          <V8StoryField value={p.extras.story} onChange={p.extras.setStory} disabled={p.publishing} />
        </>
      )}
      {p.styling && styleOpen && (
        <StylePanel text={p.text} style={p.styling.style} onChange={p.styling.setStyle} textRef={textRef} disabled={p.publishing} />
      )}
      {backupNote}
      {fileInput}
      {/* v8 (design_v3): the same tools as chips under the caption; Post stays at the top, and above the keyboard. */}
      {v8 ? (
        <div data-testid="composer-toolbar" data-design="v8">
          <ul className="v8c-tools m-0 list-none p-0" data-testid="composer-actions">
            {actions.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={a.onClick}
                  disabled={a.disabled}
                  aria-pressed={a.pressed}
                  aria-label={a.id === "topic" ? (p.topicChosen ? "Topic: change your topic" : "Topic: add a topic") : a.name}
                  className="v8c-chip"
                  data-testid={a.testId}
                >
                  <a.Icon aria-hidden="true" />
                  {a.short}
                </button>
              </li>
            ))}
          </ul>
          {inset > 0 && (
            <div className="sticky z-50 flex justify-end py-2" style={{ bottom: inset }}>
              <button type="submit" disabled={p.cannotPost} className="v8c-post" data-testid="composer-publish-keyboard">
                {publishWord}
              </button>
            </div>
          )}
        </div>
      ) : (
      <div
        className="sticky bottom-[calc(env(safe-area-inset-bottom)+92px)] z-50 -mx-4 border-t border-hairline bg-card px-2 sm:-mx-5 desk:bottom-0"
        style={inset > 0 ? { bottom: inset } : undefined}
        data-testid="composer-toolbar"
      >
        <div className="flex items-center gap-1">
        <ul className="flex flex-1 justify-around gap-1 py-2" data-testid="composer-actions">
          {actions.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={a.onClick}
                disabled={a.disabled}
                aria-pressed={a.pressed}
                aria-label={a.name}
                className="flex min-w-14 flex-col items-center gap-1 rounded-xl px-1 text-caption font-semibold text-ink-700 transition-colors disabled:opacity-50"
                data-testid={a.testId}
              >
                <span
                  aria-hidden="true"
                  className={clsx("grid size-11 place-items-center rounded-full", a.pressed ? "bg-brand-600 text-paper" : "bg-brand-50 text-brand-700")}
                >
                  <a.Icon className="size-5" />
                </span>
                <span>{a.short}</span>
              </button>
            </li>
          ))}
        </ul>
        {/* SP-PRODUCT-007F: with the keyboard up, Publish is here too, so it is in reach without scrolling back up. */}
        {pc && inset > 0 && (
          <button
            type="submit"
            disabled={p.cannotPost}
            className={clsx(buttonClass("primary", "sm"), "h-10 shrink-0 rounded-full px-4")}
            data-testid="composer-publish-keyboard"
          >
            {publishWord}
          </button>
        )}
        </div>
      </div>
      )}
      {pc?.capture && (
        <FullScreenCamera
          photos={pc.photoCamera}
          videos={pc.videoCamera}
          startKind={pc.capture}
          facing="environment"
          request={pc.request}
          name="post"
          onFile={(file) => pc.captured(file)}
          onClose={pc.closeCapture}
          onUnavailable={pc.auto ? pc.unavailable : undefined}
          onLibrary={
            mediaOn
              ? () => {
                  // The member's own tap: the camera closes first, then the picker opens (never on its own).
                  flushSync(() => pc.closeCapture());
                  p.openLibrary();
                }
              : undefined
          }
        />
      )}
    </form>
  );
}

/** SP-PRODUCT-007F: what Porcelain Create adds to the simplified composer (PhotoComposer holds the state). */
type PorcelainCreate = {
  /** The full-screen camera, open in this mode; null when it is closed. */
  capture: CameraKind | null;
  /** Whether the camera offers photos and videos (live_camera on, and photos or video posts open). */
  photoCamera: boolean;
  videoCamera: boolean;
  request?: Promise<MediaStream>;
  /** Opens the camera from the member's tap (the permission is asked inside it). */
  openCapture: (k: CameraKind) => void;
  closeCapture: () => void;
  /** The camera's photo or recording: straight to pick(), then the preview. */
  captured: (file: File) => void;
  /** A file the member chose from the library: the same pick(). */
  fromLibrary: (file: File | undefined) => void;
  source: "camera" | "library";
  mediaKind: "photo" | "video" | null;
  /** v8 (design_v3): the chosen photo's preview and the chosen video, for the feed preview. */
  previewSrc?: string | null;
  videoFile?: File | null;
  /** v8.3: the video's size once prepared (the Thumbnail frame's shape; read from the video until then). */
  videoSize?: { width: number; height: number } | null;
  /** v8.3: the video's Thumbnail: its picture (null: automatic), and how to change it. Null for a photo. */
  cover?: { url: string | null; chosen: boolean; set: (jpeg: Blob | null) => void } | null;
  /** Removes the photo or video (the caption stays). */
  discard: () => void;
  /** The camera was opened by the tap on Create itself (not from Create's choices). */
  auto: boolean;
  /** Why the camera opened from Create couldn't be used, shown on Create's choices. */
  notice: { problem: CameraProblem; kind: CameraKind } | null;
  unavailable: (problem: CameraProblem) => void;
  clearNotice: () => void;
};


/** Why the topic picker opened when Post was tapped. */
function TopicAsk() {
  return (
    <p role="alert" tabIndex={-1} className="v8c-ask" data-testid="composer-topic-ask">
      Pick a topic to post. It helps the right people find it.
    </p>
  );
}

/** The recording or chosen video, playable in the preview before it is published. */
function ReviewVideo({ file, poster }: { file: File; poster?: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!url) return null;
  return (
    <video
      src={url}
      poster={poster ?? undefined}
      controls
      playsInline
      preload="metadata"
      aria-label="Your video, ready to check before you publish"
      className="block max-h-[min(44dvh,420px)] w-full rounded-2xl bg-surface-media object-contain"
      data-testid="review-video"
    />
  );
}

/**
 * SP-PRODUCT-007F: Create's preview, full screen with the header and navigation hidden: Close, the photo or video, an
 * optional caption (and the topic, if wanted), then Retake (or Change for a chosen file) and Publish in a bar that
 * stays above the keyboard. It is the same form: Publish is PhotoComposer's submit, with every check and status.
 */
function ReviewLayer({
  p,
  pc,
  publishWord,
  textField,
  topicSection,
  backupNote,
  fileInput,
  inset,
  topicOpen,
  toggleTopic,
  mention,
  focusText,
}: {
  p: Parameters<typeof SimpleComposer>[0];
  pc: PorcelainCreate;
  publishWord: string;
  textField: ReactNode;
  topicSection: ReactNode;
  backupNote: ReactNode;
  fileInput: ReactNode;
  inset: number;
  topicOpen: boolean;
  toggleTopic: () => void;
  mention: () => void;
  focusText: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const navigate = useNavigate();
  const video = pc.mediaKind === "video";
  const v3 = useDesignV3On();
  // Close: while it publishes, Create is left (the publish carries on in the members area); otherwise the photo or
  // video goes and Create is back, with the caption kept.
  function close() {
    if (p.publishing) {
      navigate("/app");
      return;
    }
    if (p.reading) return;
    pc.discard();
    focusText();
  }
  const keys = useFullScreenLayer(layer, { onEscape: close });
  // As the keyboard comes up, the caption being written stays in view above it (the bar with Publish is pinned there).
  useEffect(() => {
    const a = typeof document !== "undefined" ? document.activeElement : null;
    if (inset > 0 && a instanceof HTMLTextAreaElement && layer.current?.contains(a)) a.scrollIntoView?.({ block: "nearest" });
  }, [inset]);
  const camera = pc.source === "camera" && (video ? pc.videoCamera : pc.photoCamera);
  function again() {
    if (camera) {
      pc.discard();
      pc.openCapture(video ? "video" : "photo");
    } else p.openLibrary();
  }
  // v8 (design_v3): the feed preview, opened from its row; Edit (or Escape) comes back here.
  const [preview, setPreview] = useState(false);
  // Post on the preview with no topic: back to the post, where the picker is open.
  useEffect(() => {
    if (p.topicAsks > 0) setPreview(false);
  }, [p.topicAsks]);
  // v8.3: the Thumbnail sheet, for a video.
  const [coverOpen, setCoverOpen] = useState(false);
  const cover = video ? pc.cover ?? null : null;
  if (v3)
    return createPortal(
      <div
        ref={layer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        {...keys}
        className="fixed inset-x-0 top-0 z-[60] flex flex-col bg-surface-page text-text-primary outline-none"
        style={{ bottom: inset, height: inset > 0 ? undefined : "100dvh" }}
        data-testid="review-layer"
        data-design="v8"
      >
        <form
          onSubmit={p.submit}
          noValidate
          aria-busy={p.publishing || undefined}
          className="flex min-h-0 flex-1 flex-col"
          data-testid="post-composer"
          data-variant="simple"
          data-layout="review"
          data-v8-compose=""
        >
          <div className="v8c-bar px-3 pb-2 pt-[max(10px,env(safe-area-inset-top))] tab:px-[max(12px,calc(50%-320px))]" data-testid="composer-bar">
            <button
              type="button"
              onClick={close}
              disabled={p.reading}
              className="v8c-back disabled:opacity-50"
              aria-label={p.publishing ? "Back, your post keeps publishing" : video ? "Back, remove video" : "Back, remove photo"}
              data-testid="review-close"
            >
              <X className="size-6" strokeWidth={2} aria-hidden="true" />
            </button>
            <h1 id={titleId}>New post</h1>
            <button type="submit" disabled={p.cannotPost} className="v8c-post" data-testid="composer-publish">
              {publishWord}
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6 pt-1 tab:px-[max(16px,calc(50%-320px))]" data-testid="review-body">
            {p.status}
            <div className="v8c-card" style={personStyle(p.profile.id)}>
            <div className="v8c-media">
              {p.media}
              {!p.reading && (
                <div className="v8c-mtools">
                  <button
                    type="button"
                    onClick={again}
                    disabled={p.busy}
                    aria-label={camera ? (video ? "Retake video" : "Retake photo") : video ? "Change video" : "Change photo"}
                    title={camera ? "Retake" : "Change"}
                    className="v8c-mtool"
                    data-testid="review-retake"
                  >
                    {camera ? <RotateCcw aria-hidden="true" /> : <ImageIcon aria-hidden="true" />}
                    {camera ? "Retake" : "Change"}
                  </button>
                </div>
              )}
            </div>
            {p.reading && <Spinner label="Getting your photo ready…" />}
            {textField}
            </div>
            <V8ComposeRows
              topic={p.topicPicker ? { chosen: p.topicChosen, label: p.topicLabel, open: topicOpen, onToggle: toggleTopic } : null}
              onMention={p.mentionsOn ? mention : undefined}
              disabled={p.publishing}
            />
            {topicOpen && p.topicPicker && (
              <div className="space-y-2" data-testid="composer-topic-panel">
                {p.topicAsks > 0 && <TopicAsk />}
                {p.topicPicker}
              </div>
            )}
            {p.extras && (
              <>
                <V8SkinPicker value={p.extras.skin} onChange={p.extras.setSkin} caption={p.text} photoSrc={pc.previewSrc ?? null} disabled={p.publishing} />
                <V8StoryField value={p.extras.story} onChange={p.extras.setStory} disabled={p.publishing} />
              </>
            )}
            <div className="v8c-list">
              {cover && pc.videoFile && (
                <button type="button" onClick={() => setCoverOpen(true)} disabled={p.publishing} className="v8c-row" data-testid="cover-open" aria-haspopup="dialog">
                  <span className="v8c-row-ic" aria-hidden="true" data-cover={cover.url ? "" : undefined}>
                    {cover.url ? <img src={cover.url} alt="" /> : <ImageIcon className="size-5" />}
                  </span>
                  <span className="v8c-row-tx">
                    <b>Thumbnail</b>
                    <span>{cover.chosen ? "Your chosen cover" : "Choose a cover from your video or a photo"}</span>
                  </span>
                  <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
                </button>
              )}
              <button type="button" onClick={() => setPreview(true)} disabled={p.reading} className="v8c-row" data-testid="v8-preview-open">
                <span className="v8c-row-ic" aria-hidden="true">
                  <Eye className="size-5" />
                </span>
                <span className="v8c-row-tx">
                  <b>Preview</b>
                  <span>See it as it will look in the feed</span>
                </span>
                <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
              </button>
            </div>
            {backupNote}
            {fileInput}
          </div>
          {inset > 0 && (
            <div className="flex justify-end border-t border-hairline bg-card px-3 py-2" data-testid="composer-toolbar">
              <button type="submit" disabled={p.cannotPost} className="v8c-post" data-testid="composer-publish-keyboard">
                {publishWord}
              </button>
            </div>
          )}
          <V8ComposePreview
            open={preview}
            onEdit={() => setPreview(false)}
            profile={p.profile}
            caption={p.text}
            topicLabel={p.topicChosen ? p.topicLabel : null}
            photoSrc={pc.previewSrc ?? null}
            videoFile={pc.videoFile ?? null}
            postWord={publishWord}
            cannotPost={p.cannotPost}
            postSkin={p.extras?.skin ?? null}
            coverSrc={cover?.url ?? null}
          />
          {cover && pc.videoFile && (
            <CoverPicker
              open={coverOpen}
              onClose={() => setCoverOpen(false)}
              video={pc.videoFile}
              width={pc.videoSize?.width ?? null}
              height={pc.videoSize?.height ?? null}
              custom={cover.chosen}
              onChoose={(jpeg) => cover.set(jpeg)}
              onAutomatic={() => cover.set(null)}
            />
          )}
        </form>
      </div>,
      document.body,
    );
  return createPortal(
    <div
      ref={layer}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      {...keys}
      className="fixed inset-x-0 top-0 z-[60] flex flex-col bg-surface-page text-text-primary outline-none"
      style={{ bottom: inset, height: inset > 0 ? undefined : "100dvh" }}
      data-testid="review-layer"
      data-design={v3 ? "v3" : undefined}
    >
    <form
      onSubmit={p.submit}
      noValidate
      aria-busy={p.publishing || undefined}
      className="flex min-h-0 flex-1 flex-col"
      data-testid="post-composer"
      data-variant="simple"
      data-layout="review"
    >
      <div className="flex items-center gap-2 border-b border-hairline px-3 pb-2 pt-[max(10px,env(safe-area-inset-top))] tab:px-[max(12px,calc(50%-320px))]" data-testid="composer-bar">
        <button
          type="button"
          onClick={close}
          disabled={p.reading}
          className="grid size-11 shrink-0 place-items-center rounded-full text-ink-800 disabled:opacity-50"
          aria-label={p.publishing ? "Close, your post keeps publishing" : video ? "Remove video" : "Remove photo"}
          data-testid="review-close"
        >
          <X className="size-6" aria-hidden="true" />
        </button>
        <div className="min-w-0 leading-tight">
          <h1 id={titleId} className="font-display text-title font-extrabold text-ink-900">
            Review
          </h1>
          <p className="text-caption text-ink-600">Add a caption and publish</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 tab:px-[max(16px,calc(50%-320px))]" data-testid="review-body">
        {p.media}
        {p.reading && <Spinner label="Getting your photo ready…" />}
        {textField}
        {topicSection}
        {backupNote}
        {fileInput}
      </div>
      <div className="grid gap-2 border-t border-hairline bg-card px-3 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] tab:px-[max(12px,calc(50%-320px))]" data-testid="composer-toolbar">
        {p.status}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={again}
            disabled={p.busy}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-body font-semibold text-ink-800 disabled:opacity-50"
            data-testid="review-retake"
          >
            {camera ? <RotateCcw className="size-5" aria-hidden="true" /> : <Images className="size-5" aria-hidden="true" />}
            {camera ? "Retake" : "Change"}
          </button>
          {p.topicPicker && (
            <button
              type="button"
              onClick={toggleTopic}
              disabled={p.publishing}
              aria-pressed={topicOpen}
              aria-label={p.topicChosen ? "Topic: change your topic" : "Topic: add a topic"}
              className={clsx("grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50", topicOpen ? "bg-brand-600 text-paper" : "bg-brand-50 text-brand-700")}
              data-testid="composer-topic"
            >
              <Hash className="size-5" aria-hidden="true" />
            </button>
          )}
          {p.mentionsOn && (
            <button
              type="button"
              onClick={mention}
              disabled={p.publishing}
              aria-label="Mention someone"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 disabled:opacity-50"
              data-testid="composer-mention"
            >
              <AtSign className="size-5" aria-hidden="true" />
            </button>
          )}
          <button
            type="submit"
            disabled={p.cannotPost}
            className={clsx(buttonClass("primary", "sm"), "ml-auto h-11 min-w-[96px] shrink-0 rounded-full px-5")}
            data-testid="composer-publish"
          >
            {publishWord}
          </button>
        </div>
      </div>
    </form>
    </div>,
    document.body,
  );
}

function keyboardInsetNow(): number {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  return vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
}

/** How far the on-screen keyboard covers the page (0 without one, or where the browser can't tell). */
export function useKeyboardInset(): number {
  // Read on the first render too, so a layer opened while the keyboard is already up is sized for it at once
  // instead of drawing one frame at full height first.
  const [inset, setInset] = useState(() => keyboardInsetNow());
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const read = () => setInset(keyboardInsetNow());
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    read();
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
    };
  }, []);
  return inset;
}

/** The composer's own status while publishing, and its failure with Try again. */
function PublishingStatus({ snap, onRetry, canRetry }: { snap: PublishSnapshot; onRetry: () => void; canRetry: boolean }) {
  const copy = publishingCopy(snap);
  if (snap.phase === "failed") {
    return (
      <div className="space-y-2" data-testid="publishing-status" data-phase="failed">
        <p className="text-sm font-semibold text-ink-900">{copy.title}</p>
        <ErrorNote error={snap.error} />
        {snap.retryable && canRetry && (
          <button type="button" onClick={onRetry} className={clsx(buttonClass("secondary", "sm"), "h-11")}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-brand-50 p-3 motion-safe:animate-fade" data-testid="publishing-status" data-phase={snap.phase}>
      {/* Founder decision (Dec 17): the Splitpost badge fills its ring as the post uploads. */}
      <UploadBadge value={snap.progress} label={copy.title} size={48} />
      <div className="min-w-0 space-y-1">
        <p role="status" className="text-sm font-semibold text-ink-900">
          {copy.title}
        </p>
        {copy.detail && <p className="text-meta leading-snug text-ink-600">{copy.detail}</p>}
      </div>
    </div>
  );
}

/** The chosen video before it is posted: a still of it, how it is getting on, and Cancel, Try again or Remove. */
function VideoDraft({
  task,
  state,
  quiet,
  onCancel,
  onRetry,
  onRemove,
}: {
  task: VideoTask;
  state: VideoTaskState;
  quiet: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onRemove: () => void;
}) {
  const [still, setStill] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const u = URL.createObjectURL(task.file);
    setStill(u);
    return () => URL.revokeObjectURL(u);
  }, [task]);
  const busy = state.stage !== "done" && state.stage !== "failed";
  const ready = state.stage === "done" && state.result !== null;
  return (
    <div className="flex gap-3 rounded-2xl bg-paper p-3" data-testid="video-attachment">
      <span className="relative grid h-20 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-linear-to-br from-brand-600 to-brand-800 text-paper">
        {still && (
          <video src={`${still}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
        )}
        {!quiet && busy ? (
          <>
            <span className="absolute inset-0 bg-ink-900/45" aria-hidden="true" />
            <UploadBadge value={state.progress} label="Getting your video ready" size={48} tone="dark" className="relative" />
          </>
        ) : (
          <Clapperboard className="relative h-4 w-4" aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="min-w-0 truncate text-sm font-semibold text-ink-900">{task.file.name || "Your video"}</p>
        {!quiet && busy && (
          <>
            <p role="status" className="text-sm text-ink-700">
              {videoDraftCopy(state)}
            </p>
            <p className="text-meta text-ink-600">You can keep writing while it gets ready.</p>
          </>
        )}
        {ready && !quiet && (
          <>
            <p role="status" className="text-sm text-ink-700">
              {videoDraftCopy(state)}
            </p>
            {state.result!.prepared.dropped.some((d) => d.startsWith("audio")) && (
              <p className="text-meta text-ink-600">
                This browser couldn't keep the sound, so the video will play without it. Remove it if you'd rather try another device.
              </p>
            )}
          </>
        )}
        {state.stage === "failed" && !quiet && <Message tone="error">{messageFor(state.error)}</Message>}
        {!quiet && (
          <div className="flex flex-wrap gap-2">
            {busy && (
              <button type="button" onClick={onCancel} className={clsx(buttonClass("secondary", "sm"), "h-11")}>
                <X className="h-4 w-4" aria-hidden="true" /> Cancel
              </button>
            )}
            {state.stage === "failed" && canRetry(state.error) && (
              <button type="button" onClick={onRetry} className={clsx(buttonClass("secondary", "sm"), "h-11")}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
              </button>
            )}
            {!busy && (
              <button type="button" onClick={onRemove} className={clsx(buttonClass("secondary", "sm"), "h-11")}>
                <X className="h-4 w-4" aria-hidden="true" /> Remove video
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Moderators: the reported photo, and photo storage.

export function ReportPhoto({ reportId }: { reportId: string }) {
  const api = useAppApi();
  const [photo, setPhoto] = useState<
    (PhotoLinks & { description: string | null }) | null | undefined
  >(undefined);
  useEffect(() => {
    let live = true;
    api.modReportPhoto(reportId).then(
      (p) => live && setPhoto(p),
      () => live && setPhoto(null),
    );
    return () => {
      live = false;
    };
  }, [api, reportId]);
  if (!photo) return null;
  return (
    <figure className="mt-2 space-y-1">
      <img
        src={photo.full}
        alt={photo.description ?? "The reported photo"}
        className="max-h-96 w-full rounded-xl bg-ink-100 object-contain"
      />
      <figcaption className="text-meta text-ink-500">
        The reported photo{photo.description ? `: ${photo.description}` : ""}.
        Kept as evidence while this report is kept.
      </figcaption>
    </figure>
  );
}

const mb = (n: number | null) =>
  n === null ? "not set" : `${(n / 1_048_576).toFixed(1)} MB`;

export function PhotoStoragePanel({ founder }: { founder: boolean }) {
  const api = useAppApi();
  const [status, setStatus] = useState<MediaStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<"drain" | "check" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [checks, setChecks] = useState<Array<{ ms: number; ok: boolean }>>([]);
  const load = useCallback(async () => {
    try {
      setStatus(await api.mediaStatus());
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  async function drainNow() {
    setBusy("drain");
    setDone(null);
    setError(null);
    try {
      const r = await api.modMediaDrain();
      setDone(
        r.failed > 0
          ? `${r.deleted} deleted; ${r.failed} couldn't be deleted and will be retried.`
          : `${r.deleted} deleted.`,
      );
      await load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }
  async function runChecks() {
    setBusy("check");
    setDone(null);
    setError(null);
    setChecks([]);
    try {
      const results: Array<{ ms: number; ok: boolean }> = [];
      for (let seed = 1; seed <= 6; seed++) {
        results.push(await api.runPhotoCheck(seed));
        setChecks([...results]);
      }
      setDone(
        results.every((r) => r.ok)
          ? "All six checks passed."
          : "Some checks were too slow. Photos can't be turned on yet.",
      );
      await load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  if (status === null && error === null)
    return <Spinner label="Loading photo storage…" />;
    // Deletions keep being queued after photos are turned off, so the schedule matters whenever files are waiting.
  const stale = Boolean(status && (status.photosEnabled || status.queued > 0) && (!status.lastScheduledAt || Date.now() - Date.parse(status.lastScheduledAt) > 2 * 3600_000))
    status?.photosEnabled &&
    (!status.lastScheduledAt ||
      Date.now() - Date.parse(status.lastScheduledAt) > 2 * 3600_000);
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">
        Photo storage
      </h2>
      {status && (
        <>
          <dl className="grid grid-cols-1 gap-2 text-sm min-[400px]:grid-cols-2">
            <div>
              <dt className="text-ink-500">Photo posting</dt>
              <dd className="font-semibold text-ink-900">
                {status.photosEnabled ? "On" : "Off"}
              </dd>
            </div>
            <div>
              <dt className="text-ink-500">Stored (cap)</dt>
              <dd className="font-semibold text-ink-900">
                {mb(status.usedBytes)} ({mb(status.capBytes)})
              </dd>
            </div>
            <div>
              <dt className="text-ink-500">Waiting to be deleted</dt>
              <dd className="font-semibold text-ink-900">{status.queued}</dd>
            </div>
            <div>
              <dt className="text-ink-500">Kept as evidence for reports</dt>
              <dd className="font-semibold text-ink-900">{status.held}</dd>
            </div>
            <div>
              <dt className="text-ink-500">Last scheduled cleanup</dt>
              <dd className="font-semibold text-ink-900">
                {status.lastScheduledAt ? (
                  <When iso={status.lastScheduledAt} />
                ) : (
                  "Never"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-ink-500">Egress thresholds</dt>
              <dd className="font-semibold text-ink-900">
                {status.egressReviewGb === null
                  ? "not set"
                  : `review at ${status.egressReviewGb} GB, pause at ${status.egressPauseGb} GB`}
              </dd>
            </div>
          </dl>
          {status.failing > 0 && (
            <Message tone="error">{`${status.failing} file(s) failed to delete at least 3 times${status.gaveUp ? ` (${status.gaveUp} gave up after 8 tries)` : ""}. Check the function's logs.`}</Message>
          )}
          {stale && (
            <Message tone="error">
              The scheduled cleanup hasn't run in the last 2 hours. Check the
              schedule (docs/PHOTOS.md).
            </Message>
          )}
          {status.lastRunFailed && (
            <Message tone="error">
              The last cleanup pass couldn't delete every file. It will retry.
            </Message>
          )}
          {status.heldOpenOver30Days > 0 && (
            <Message tone="info">{`${status.heldOpenOver30Days} photo(s) are held for reports open more than 30 days. Please resolve those reports.`}</Message>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={drainNow}
          disabled={busy !== null}
          className={buttonClass("secondary", "sm")}
        >
          {busy === "drain" ? "Cleaning up…" : "Run cleanup now"}
        </button>
        {founder && (
          <button
            type="button"
            onClick={runChecks}
            disabled={busy !== null}
            className={buttonClass("secondary", "sm")}
          >
            {busy === "check" ? "Checking…" : "Run processing check"}
          </button>
        )}
      </div>
      {checks.length > 0 && (
        <ol
          className="list-decimal pl-5 text-sm text-ink-700"
          aria-label="Processing check results"
        >
          {checks.map((c, i) => (
            <li key={i}>
              {c.ms} ms, {c.ok ? "passed" : "too slow"}
            </li>
          ))}
        </ol>
      )}
      {done && <Message tone="success">{done}</Message>}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      <p className="text-meta text-ink-500">
        Files are deleted by the server on a schedule, with retries. Reported
        photos are kept while their report is kept.
      </p>
    </Card>
  );
}

/** A photo post's picture, cropped to fill a grid tile (Discover, Profile). Decorative: the tile's link names the post. */
export function PhotoThumb({ post }: { post: Post }) {
  const { links } = usePhotoLinks(post.id);
  if (!links) return <span className="absolute inset-0 animate-pulse bg-ink-100" aria-hidden="true" />;
  return <img src={links.feed} alt="" aria-hidden="true" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />;
}

/**
 * SP-PRODUCT-004 v1.1 ("When something goes wrong"): Cancel or Close on Create. With nothing written or attached it
 * leaves at once; with work to lose it asks in view first. Keep editing returns to the draft untouched.
 */
function LeaveComposer({ dirty, className, ariaLabel, children }: { dirty: boolean; className: string; ariaLabel?: string; children: React.ReactNode }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  if (!dirty)
    return (
      <Link to="/app" aria-label={ariaLabel} className={className}>
        {children}
      </Link>
    );
  return (
    <>
      <button type="button" aria-label={ariaLabel} className={className} onClick={() => setAsking(true)} data-testid="composer-leave">
        {children}
      </button>
      <ConfirmSheet
        open={asking}
        title="Discard this post?"
        description="What you've written and attached will be lost."
        confirmLabel="Discard"
        busyLabel="Discarding…"
        cancelLabel="Keep editing"
        onConfirm={async () => navigate("/app")}
        onClose={() => setAsking(false)}
        testId="discard-draft"
      />
    </>
  );
}
