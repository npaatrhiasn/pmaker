import {
  effectivePresenterId,
  type DeckChapter,
  type DeckManifest,
  type Presenter,
  type SlideReference
} from "../../core/model/deck-manifest";
import { t } from "../../i18n/i18n";

export interface DeckExplorerActions {
  onCreateSlide(chapterId: string): void;
  onCreateChapter(): void;
  onDeleteChapter(chapterId: string): void;
  onSelectSlide(slideId: string): void;
  onRenameSlide(slideId: string, title: string): void;
  onRenameChapter(chapterId: string, title: string): void;
  onDuplicateSlide(slideId: string): void;
  onDeleteSlide(slideId: string): void;
  onMoveSlide(
    slideId: string,
    targetChapterId: string,
    targetSlideId?: string,
    placeAfter?: boolean
  ): void;
  onReorderChapter(chapterId: string, targetChapterId: string, placeAfter: boolean): void;
  onAssignSlidePresenter(slideId: string, presenterId: string | null | undefined): void;
  onAssignChapterPresenter(chapterId: string, presenterId: string | null): void;
  onManagePresenters(): void;
}

export function renderDeckExplorer(
  container: HTMLElement,
  manifest: DeckManifest,
  selectedSlideId: string | undefined,
  actions: DeckExplorerActions
): void {
  container.replaceChildren();

  const toolbar = document.createElement("div");
  toolbar.className = "explorer-toolbar";

  const heading = document.createElement("span");
  heading.className = "explorer-heading";
  heading.textContent = t("SLIDES");

  const chapterButton = createToolbarButton(t("+ Chapter"), t("Add a chapter"));
  chapterButton.addEventListener("click", actions.onCreateChapter);

  const slideButton = createToolbarButton(t("+ Slide"), t("Add a slide to the current chapter"));
  slideButton.addEventListener("click", () => {
    const currentChapter = findChapter(manifest, selectedSlideId) ?? manifest.chapters[0];
    if (currentChapter) actions.onCreateSlide(currentChapter.id);
    else actions.onCreateChapter();
  });

  toolbar.append(heading, chapterButton, slideButton);
  container.append(toolbar);

  const list = document.createElement("div");
  list.className = "explorer-list";

  // Slides are numbered across the whole presentation, not per chapter.
  let deckNumber = 0;
  manifest.chapters.forEach((chapter) => {
    const section = document.createElement("section");
    section.className = "chapter-block";
    section.dataset.chapterId = chapter.id;

    const chapterHeader = document.createElement("div");
    chapterHeader.className = "chapter-row";
    chapterHeader.draggable = true;
    chapterHeader.dataset.chapterId = chapter.id;

    const dragHandle = document.createElement("span");
    dragHandle.className = "drag-handle";
    dragHandle.textContent = "⠿";
    dragHandle.title = t("Drag to reorder chapter");

    const chapterName = document.createElement("span");
    chapterName.className = "chapter-name";
    chapterName.textContent = chapter.title;
    chapterName.title = t("Double-click to rename chapter");

    const chapterCount = document.createElement("span");
    chapterCount.className = "chapter-count";
    chapterCount.textContent = String(chapter.slides.length);

    const addToChapter = createIconButton("+", t("Add slide to chapter"));
    addToChapter.addEventListener("click", () => actions.onCreateSlide(chapter.id));

    chapterHeader.append(dragHandle, chapterName, chapterCount, addToChapter);
    section.append(chapterHeader);

    chapterName.addEventListener("dblclick", () => {
      startInlineEdit(chapterName, chapter.title, (value) => {
        actions.onRenameChapter(chapter.id, value);
      });
    });

    chapterHeader.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      showContextMenu(event.clientX, event.clientY, [
        {
          label: t("Rename chapter"),
          action: () => {
            const value = window.prompt(t("Chapter name"), chapter.title);
            if (value?.trim()) actions.onRenameChapter(chapter.id, value);
          }
        },
        {
          label: t("Add slide"),
          action: () => actions.onCreateSlide(chapter.id)
        },
        {
          label: t("Delete chapter"),
          icon: "trash",
          danger: true,
          action: () => actions.onDeleteChapter(chapter.id)
        }
      ]);
    });

    chapterHeader.addEventListener("dragstart", (event) => {
      if ((event.target as HTMLElement).closest("button")) {
        event.preventDefault();
        return;
      }
      event.dataTransfer?.setData("application/x-pmaker-chapter", chapter.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      chapterHeader.classList.add("dragging");
    });

    chapterHeader.addEventListener("dragend", () => {
      chapterHeader.classList.remove("dragging");
      clearDropIndicators(list, ".chapter-block[data-drop-position]");
    });

    // Listen on the whole chapter block, not only its heading. This allows a
    // chapter to be dropped even when the pointer is over its slide list.
    section.addEventListener("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("application/x-pmaker-chapter")) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";

      const bounds = chapterHeader.getBoundingClientRect();
      const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
      setDropIndicator(list, ".chapter-block[data-drop-position]", section, position);
    });

    section.addEventListener("dragleave", (event) => {
      if (!section.contains(event.relatedTarget as Node | null)) {
        section.removeAttribute("data-drop-position");
      }
    });

    section.addEventListener("drop", (event) => {
      const draggedId = event.dataTransfer?.getData("application/x-pmaker-chapter");
      if (!draggedId) return;
      event.preventDefault();

      const bounds = chapterHeader.getBoundingClientRect();
      const after = event.clientY >= bounds.top + bounds.height / 2;
      clearDropIndicators(list, ".chapter-block[data-drop-position]");
      if (draggedId !== chapter.id) {
        actions.onReorderChapter(draggedId, chapter.id, after);
      }
    });

    const slides = document.createElement("div");
    slides.className = "chapter-slides";
    slides.dataset.chapterId = chapter.id;

    chapter.slides.forEach((slide) => {
      deckNumber += 1;
      const row = createSlideRow(
        slide,
        chapter.id,
        deckNumber,
        selectedSlideId === slide.id,
        manifest.chapters,
        manifest.presenters ?? [],
        effectivePresenterId(chapter, slide),
        actions,
        list
      );
      slides.append(row);
    });

    slides.addEventListener("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("application/x-pmaker-slide")) return;
      if ((event.target as HTMLElement).closest(".slide-row")) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      setDropIndicator(list, ".slide-row[data-drop-position], .chapter-slides[data-drop-position]", slides, "end");
    });

    slides.addEventListener("dragleave", (event) => {
      if (!slides.contains(event.relatedTarget as Node | null)) {
        slides.removeAttribute("data-drop-position");
      }
    });

    slides.addEventListener("drop", (event) => {
      const slideId = event.dataTransfer?.getData("application/x-pmaker-slide");
      if (!slideId || (event.target as HTMLElement).closest(".slide-row")) return;
      event.preventDefault();
      clearDropIndicators(list, ".slide-row[data-drop-position], .chapter-slides[data-drop-position]");
      actions.onMoveSlide(slideId, chapter.id);
    });

    section.append(slides);
    list.append(section);
  });

  if (manifest.chapters.length === 0) {
    const empty = document.createElement("div");
    empty.className = "explorer-empty";
    empty.textContent = t("No chapters yet. Add one to start building your deck.");
    list.append(empty);
  }

  container.append(list);

  const presenterPanel = document.createElement("div");
  presenterPanel.className = "presenter-panel";

  const presenterHeader = document.createElement("div");
  presenterHeader.className = "presenter-panel-header";

  const presenterHeading = document.createElement("div");
  presenterHeading.className = "presenter-heading";
  presenterHeading.textContent = t("PRESENTER");

  const manageButton = document.createElement("button");
  manageButton.type = "button";
  manageButton.className = "presenter-manage-button";
  manageButton.append(
    createPresenterActionIcon("M10.9 2.7a2.1 2.1 0 0 1 3 3L6 13.6l-3.5.9.9-3.5 7.5-8.3Z"),
    document.createTextNode(t("Manage"))
  );
  manageButton.addEventListener("click", actions.onManagePresenters);

  presenterHeader.append(presenterHeading, manageButton);
  presenterPanel.append(presenterHeader);

  const selected = findSlide(manifest, selectedSlideId);
  const selectedChapter = findChapter(manifest, selectedSlideId);
  const select = document.createElement("select");
  select.className = "presenter-select";
  select.disabled = !selected || !selectedChapter;

  if (selected && selectedChapter) {
    const inherited = document.createElement("option");
    inherited.value = "inherit";
    const chapterPresenter = getPresenter(manifest.presenters ?? [], selectedChapter.presenterId);
    inherited.textContent = chapterPresenter
      ? t("Chapter default · {name}", { name: chapterPresenter.name })
      : t("Use chapter default");
    select.append(inherited);

    const none = document.createElement("option");
    none.value = "none";
    none.textContent = t("No presenter");
    select.append(none);

    for (const presenter of manifest.presenters ?? []) {
      const option = document.createElement("option");
      option.value = presenter.id;
      option.textContent = presenter.name;
      select.append(option);
    }

    select.value = selected.presenterId === undefined
      ? "inherit"
      : selected.presenterId === null
        ? "none"
        : selected.presenterId;

    select.addEventListener("change", () => {
      const value = select.value === "inherit"
        ? undefined
        : select.value === "none"
          ? null
          : select.value;
      actions.onAssignSlidePresenter(selected.id, value);
    });
  } else {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = t("Select a slide first");
    select.append(option);
  }

  presenterPanel.append(select);

  const wholeChapterButton = document.createElement("button");
  wholeChapterButton.type = "button";
  wholeChapterButton.className = "presenter-chapter-action";
  wholeChapterButton.append(
    createPresenterActionIcon("M4 3v5a3 3 0 0 0 3 3h9m-4-4 4 4-4 4"),
    document.createTextNode(t("Apply to chapter"))
  );
  wholeChapterButton.disabled = !selectedChapter;
  wholeChapterButton.addEventListener("click", () => {
    if (!selectedChapter) return;
    const value = select.value === "inherit"
      ? (selectedChapter.presenterId ?? null)
      : select.value === "none"
        ? null
        : select.value;
    actions.onAssignChapterPresenter(selectedChapter.id, value);
  });

  presenterPanel.append(wholeChapterButton);
  container.append(presenterPanel);
}

function createSlideRow(
  slide: SlideReference,
  chapterId: string,
  index: number,
  selected: boolean,
  chapters: DeckChapter[],
  presenters: Presenter[],
  presenterId: string | undefined,
  actions: DeckExplorerActions,
  explorerList: HTMLElement
): HTMLElement {
  const row = document.createElement("div");
  row.className = "slide-row" + (selected ? " is-active" : "");
  row.draggable = true;
  row.dataset.slideId = slide.id;
  row.dataset.chapterId = chapterId;

  const main = document.createElement("button");
  main.type = "button";
  main.className = "slide-row-main";
  main.title = t("Select slide");

  const number = document.createElement("span");
  number.className = "slide-number";
  number.textContent = String(index).padStart(2, "0");

  const title = document.createElement("span");
  title.className = "slide-title";
  title.textContent = slide.title ?? fileName(slide.file);

  const presenter = presenters.find((item) => item.id === presenterId);
  if (presenter) {
    const marker = document.createElement("span");
    marker.className = presenter.icon ? "presenter-token" : "presenter-dot";
    marker.title = presenter.name;
    if (presenter.icon) {
      marker.textContent = presenter.icon;
    } else {
      marker.style.backgroundColor = presenter.color;
    }
    main.append(number, marker, title);
  } else {
    main.append(number, title);
  }

  main.addEventListener("click", () => actions.onSelectSlide(slide.id));
  title.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    startInlineEdit(title, slide.title ?? fileName(slide.file), (value) => {
      actions.onRenameSlide(slide.id, value);
    });
  });

  row.append(main);

  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    showContextMenu(event.clientX, event.clientY, [
      {
        label: t("Open slide"),
        action: () => actions.onSelectSlide(slide.id)
      },
      {
        label: t("Rename"),
        action: () => {
          const value = window.prompt(t("Slide name"), slide.title ?? fileName(slide.file));
          if (value?.trim()) actions.onRenameSlide(slide.id, value);
        }
      },
      {
        label: t("Duplicate"),
        action: () => actions.onDuplicateSlide(slide.id)
      },
      {
        label: t("Move to chapter"),
        submenu: chapters
          .filter((chapter) => chapter.id !== chapterId)
          .map((chapter) => ({
            label: chapter.title,
            action: () => actions.onMoveSlide(slide.id, chapter.id)
          }))
      },
      {
        label: t("Delete slide"),
        icon: "trash",
        danger: true,
        action: () => actions.onDeleteSlide(slide.id)
      }
    ]);
  });

  row.addEventListener("dragstart", (event) => {
    event.dataTransfer?.setData("application/x-pmaker-slide", slide.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    row.classList.add("dragging");
  });

  row.addEventListener("dragend", () => {
    row.classList.remove("dragging");
    clearDropIndicators(explorerList, ".slide-row[data-drop-position], .chapter-slides[data-drop-position]");
  });

  row.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("application/x-pmaker-slide")) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";

    const bounds = row.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setDropIndicator(
      explorerList,
      ".slide-row[data-drop-position], .chapter-slides[data-drop-position]",
      row,
      position
    );
  });

  row.addEventListener("dragleave", (event) => {
    if (!row.contains(event.relatedTarget as Node | null)) {
      row.removeAttribute("data-drop-position");
    }
  });

  row.addEventListener("drop", (event) => {
    const draggedId = event.dataTransfer?.getData("application/x-pmaker-slide");
    if (!draggedId) return;
    event.preventDefault();

    const bounds = row.getBoundingClientRect();
    const after = event.clientY >= bounds.top + bounds.height / 2;
    clearDropIndicators(explorerList, ".slide-row[data-drop-position], .chapter-slides[data-drop-position]");
    if (draggedId !== slide.id) {
      actions.onMoveSlide(draggedId, chapterId, slide.id, after);
    }
  });

  return row;
}


function setDropIndicator(
  container: HTMLElement,
  selector: string,
  target: HTMLElement,
  position: "before" | "after" | "end"
): void {
  clearDropIndicators(container, selector);
  target.dataset.dropPosition = position;
}

function clearDropIndicators(container: HTMLElement, selector: string): void {
  container.querySelectorAll<HTMLElement>(selector).forEach((element) => {
    element.removeAttribute("data-drop-position");
  });
}

interface ContextMenuItem {
  label: string;
  action?: () => void;
  danger?: boolean;
  disabled?: boolean;
  icon?: "trash";
  submenu?: ContextMenuItem[];
}

let activeContextMenu: HTMLDivElement | undefined;

function closeContextMenu(): void {
  activeContextMenu?.remove();
  activeContextMenu = undefined;
}

document.addEventListener("pointerdown", (event) => {
  if (activeContextMenu && !activeContextMenu.contains(event.target as Node)) {
    closeContextMenu();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeContextMenu();
});

window.addEventListener("scroll", closeContextMenu, true);
window.addEventListener("blur", closeContextMenu);

function showContextMenu(
  x: number,
  y: number,
  items: ContextMenuItem[]
): void {
  closeContextMenu();

  const menu = document.createElement("div");
  menu.className = "slide-context-menu";
  menu.setAttribute("role", "menu");

  for (const item of items) {
    const wrapper = document.createElement("div");
    wrapper.className = "context-menu-item-wrap";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "context-menu-item";
    if (item.danger) button.classList.add("danger");
    button.disabled = Boolean(item.disabled);
    button.setAttribute("role", "menuitem");

    const label = document.createElement("span");
    label.textContent = item.label;

    if (item.icon === "trash") {
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.classList.add("context-menu-icon");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      const iconPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      iconPath.setAttribute(
        "d",
        "M3 6h18M8 6V4h8v2m2 0-1 14H7L6 6m4 4v6m4-6v6"
      );
      icon.append(iconPath);
      button.classList.add("has-icon");
      button.append(icon, label);
    } else {
      button.append(label);
    }

    if (item.submenu) {
      button.classList.add("has-submenu");
      const arrow = document.createElement("span");
      arrow.className = "context-menu-arrow";
      arrow.textContent = "›";
      button.append(arrow);

      const submenu = document.createElement("div");
      submenu.className = "context-submenu";
      submenu.hidden = true;

      if (item.submenu.length === 0) {
        const empty = document.createElement("div");
        empty.className = "context-menu-empty";
        empty.textContent = t("No other chapters");
        submenu.append(empty);
      } else {
        for (const child of item.submenu) {
          const childButton = document.createElement("button");
          childButton.type = "button";
          childButton.className = "context-menu-item";
          childButton.textContent = child.label;
          childButton.addEventListener("click", () => {
            closeContextMenu();
            child.action?.();
          });
          submenu.append(childButton);
        }
      }

      button.addEventListener("click", (event) => {
        event.stopPropagation();
        submenu.hidden = !submenu.hidden;
        wrapper.classList.toggle("submenu-open", !submenu.hidden);
      });
      wrapper.append(button, submenu);
    } else {
      button.addEventListener("click", () => {
        closeContextMenu();
        item.action?.();
      });
      wrapper.append(button);
    }

    menu.append(wrapper);
  }

  document.body.append(menu);
  activeContextMenu = menu;

  const bounds = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  if (left + bounds.width + 190 > window.innerWidth) {
    menu.classList.add("opens-left");
  }
}

function startInlineEdit(
  element: HTMLElement,
  currentValue: string,
  onCommit: (value: string) => void
): void {
  const input = document.createElement("input");
  input.className = "inline-rename-input";
  input.value = currentValue;
  element.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = (commit: boolean): void => {
    if (finished) return;
    finished = true;
    if (commit && input.value.trim()) onCommit(input.value);
    else input.replaceWith(element);
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
}

function createToolbarButton(label: string, title: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "explorer-add-button";
  button.textContent = label;
  button.title = title;
  return button;
}

function createIconButton(label: string, title: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row-icon-button";
  button.textContent = label;
  button.title = title;
  button.setAttribute("aria-label", title);
  return button;
}

function createPresenterActionIcon(path: string): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("width", "14");
  icon.setAttribute("height", "14");
  icon.setAttribute("aria-hidden", "true");

  const shape = document.createElementNS(namespace, "path");
  shape.setAttribute("d", path);
  shape.setAttribute("fill", "none");
  shape.setAttribute("stroke", "currentColor");
  shape.setAttribute("stroke-width", "1.5");
  shape.setAttribute("stroke-linecap", "round");
  shape.setAttribute("stroke-linejoin", "round");
  icon.append(shape);
  return icon;
}

function findSlide(manifest: DeckManifest, slideId: string | undefined): SlideReference | undefined {
  if (!slideId) return undefined;
  return manifest.chapters.flatMap((chapter) => chapter.slides).find((slide) => slide.id === slideId);
}

function findChapter(manifest: DeckManifest, slideId: string | undefined) {
  if (!slideId) return undefined;
  return manifest.chapters.find((chapter) => chapter.slides.some((slide) => slide.id === slideId));
}

function getPresenter(presenters: Presenter[], presenterId: string | null | undefined) {
  return presenters.find((presenter) => presenter.id === presenterId);
}

function fileName(path: string): string {
  return path.split("/").at(-1) ?? path;
}
