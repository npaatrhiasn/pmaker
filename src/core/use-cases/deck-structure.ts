import type { DeckChapter, DeckManifest, SlideReference } from "../model/deck-manifest";
import type { PmakerDocument } from "../model/pmaker-document";

export function createChapter(
  manifest: DeckManifest,
  title = `Chapter ${manifest.chapters.length + 1}`
): DeckChapter {
  const chapter: DeckChapter = {
    id: createId("chapter"),
    title,
    slides: []
  };

  manifest.chapters.push(chapter);
  return chapter;
}

export function deleteChapter(document: PmakerDocument, chapterId: string): void {
  const index = document.manifest.chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index < 0) return;

  const [chapter] = document.manifest.chapters.splice(index, 1);
  const removedSlideFiles = new Set(chapter.slides.map((slide) => slide.file));
  document.files = document.files.filter((file) => !removedSlideFiles.has(file.path));
}

export function renameChapter(
  manifest: DeckManifest,
  chapterId: string,
  title: string
): void {
  const chapter = manifest.chapters.find((item) => item.id === chapterId);
  if (chapter && title.trim()) chapter.title = title.trim();
}

export function renameSlide(
  manifest: DeckManifest,
  slideId: string,
  title: string
): void {
  const slide = manifest.chapters
    .flatMap((chapter) => chapter.slides)
    .find((item) => item.id === slideId);

  if (slide && title.trim()) slide.title = title.trim();
}

export function createSlide(
  document: PmakerDocument,
  chapterId: string
): SlideReference {
  const chapter = requireChapter(document.manifest, chapterId);
  const slideId = createId("slide");
  const file = `slides/${slideId}.html`;
  const totalSlides = document.manifest.chapters.reduce(
    (total, item) => total + item.slides.length,
    0
  );
  const title = `Slide ${totalSlides + 1}`;

  const slide: SlideReference = { id: slideId, file, title };
  chapter.slides.push(slide);
  document.files.push({
    path: file,
    data: new TextEncoder().encode(createSlideHtml(title))
  });

  return slide;
}

export function duplicateSlide(
  document: PmakerDocument,
  slideId: string
): SlideReference {
  const chapter = requireChapterForSlide(document.manifest, slideId);
  const source = chapter.slides.find((slide) => slide.id === slideId);
  if (!source) throw new Error("The selected slide no longer exists.");

  const sourceFile = document.files.find((file) => file.path === source.file);
  if (!sourceFile) throw new Error(`Missing source file: ${source.file}.`);

  const id = createId("slide");
  const path = `slides/${id}.html`;
  const duplicate: SlideReference = {
    ...source,
    id,
    file: path,
    title: `${source.title ?? "Slide"} copy`
  };

  chapter.slides.splice(chapter.slides.indexOf(source) + 1, 0, duplicate);
  document.files.push({ path, data: sourceFile.data.slice() });
  return duplicate;
}

export function deleteSlide(document: PmakerDocument, slideId: string): void {
  const chapter = requireChapterForSlide(document.manifest, slideId);
  const index = chapter.slides.findIndex((slide) => slide.id === slideId);
  if (index < 0) return;

  const [removed] = chapter.slides.splice(index, 1);
  document.files = document.files.filter((file) => file.path !== removed.file);
}

export function moveSlide(
  manifest: DeckManifest,
  slideId: string,
  targetChapterId: string,
  targetSlideId?: string,
  placeAfter = false
): void {
  const sourceChapter = requireChapterForSlide(manifest, slideId);
  const targetChapter = requireChapter(manifest, targetChapterId);
  const sourceIndex = sourceChapter.slides.findIndex((slide) => slide.id === slideId);
  const [slide] = sourceChapter.slides.splice(sourceIndex, 1);

  if (!targetSlideId) {
    targetChapter.slides.push(slide);
    return;
  }

  const targetIndex = targetChapter.slides.findIndex((item) => item.id === targetSlideId);
  if (targetIndex < 0) {
    targetChapter.slides.push(slide);
    return;
  }

  targetChapter.slides.splice(targetIndex + (placeAfter ? 1 : 0), 0, slide);
}

export function reorderChapter(
  manifest: DeckManifest,
  chapterId: string,
  targetChapterId: string,
  placeAfter = false
): void {
  if (chapterId === targetChapterId) return;

  const fromIndex = manifest.chapters.findIndex((chapter) => chapter.id === chapterId);
  const targetIndex = manifest.chapters.findIndex((chapter) => chapter.id === targetChapterId);
  if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return;

  // Compute the insertion point in the original array, then compensate for
  // removing the dragged chapter. This keeps before/after semantics explicit
  // in both directions (moving upward and moving downward).
  const desiredIndex = targetIndex + (placeAfter ? 1 : 0);
  const [chapter] = manifest.chapters.splice(fromIndex, 1);
  const insertionIndex = desiredIndex > fromIndex ? desiredIndex - 1 : desiredIndex;
  manifest.chapters.splice(insertionIndex, 0, chapter);
}

export function assignSlidePresenter(
  manifest: DeckManifest,
  slideId: string,
  presenterId: string | null | undefined
): void {
  const slide = manifest.chapters
    .flatMap((chapter) => chapter.slides)
    .find((item) => item.id === slideId);
  if (!slide) return;

  if (presenterId === undefined) delete slide.presenterId;
  else slide.presenterId = presenterId;
}

export function assignChapterPresenter(
  manifest: DeckManifest,
  chapterId: string,
  presenterId: string | null
): void {
  const chapter = requireChapter(manifest, chapterId);
  chapter.presenterId = presenterId;

  // Slides inherit the chapter default unless they have an explicit override.
  for (const slide of chapter.slides) delete slide.presenterId;
}

function requireChapter(manifest: DeckManifest, chapterId: string): DeckChapter {
  const chapter = manifest.chapters.find((item) => item.id === chapterId);
  if (!chapter) throw new Error(`Chapter not found: ${chapterId}.`);
  return chapter;
}

function requireChapterForSlide(manifest: DeckManifest, slideId: string): DeckChapter {
  const chapter = manifest.chapters.find((item) =>
    item.slides.some((slide) => slide.id === slideId)
  );
  if (!chapter) throw new Error(`Slide not found: ${slideId}.`);
  return chapter;
}

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** Whether a slide still has the placeholder page of a new slide (whatever its title). */
export function isBlankSlideHtml(html: string): boolean {
  const strip = (value: string): string => value.replace(/<title>[\s\S]*?<\/title>/, "").trim();
  return strip(html) === strip(createSlideHtml(""));
}

function createSlideHtml(title: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { width: 1280px; height: 720px; margin: 0; }
    body {
      display: grid;
      place-items: center;
      background: #f7f7fb;
      color: #242435;
      font-family: Inter, ui-sans-serif, system-ui, sans-serif;
    }
    main { width: 900px; }
    .eyebrow {
      color: #777e8d;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 2px;
      text-transform: uppercase;
    }
    h1 { margin: 22px 0 16px; font-size: 76px; letter-spacing: -4px; line-height: 1; }
    p { color: #777e8d; font-size: 24px; }
  </style>
</head>
<body>
  <main>
    <div class="eyebrow">01 / SECTION</div>
    <h1>Your next idea starts here.</h1>
    <p>Replace this content with your slide.</p>
  </main>
</body>
</html>
`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
