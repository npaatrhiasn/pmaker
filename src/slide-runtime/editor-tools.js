/*
 * PMaker editor tools, injected only into the editor preview (never into
 * exports). Two modes, chosen by the editor with
 * { type: 'pmaker:set-tool', tool: 'arrange' | 'annotate' }:
 *  - arrange (the normal mode): everything is done on the slide itself.
 *    Dragging a block (data-pm-block) moves it, clicking it shows its toolbar,
 *    clicking it again takes a part of it (a card, a picture…), deeper at each
 *    click; clicking a text writes in it, and the grip of the frame moves that
 *    text alone. Hovering an image or a video shows "Replace". Guides snap to
 *    the slide and to the other blocks. Each change is sent to the editor,
 *    which writes it into the slide source;
 *  - annotate: the editor draws on top; this script only answers hit tests
 *    (which blocks are under a mark).
 */
(function () {
  var LABELS = window.__pmakerEditorLabels || {};
  var slideId = window.__pmakerSlideId;
  var revision = window.__pmakerRevision;
  var tool = '';
  var SNAP = 6;
  /** The slide is being shown, or its overlays placed: nothing here answers. */
  function idle() {
    return tool !== 'arrange' || document.body.hasAttribute('data-pmaker-presentation') || document.body.hasAttribute('data-pmaker-overlay-editing');
  }

  function post(message) {
    message.slideId = slideId;
    message.revision = revision;
    window.parent.postMessage(message, '*');
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    node.setAttribute('data-pmaker-editor-ui', '');
    if (attrs) Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }
  function slideSize() {
    return { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
  }
  function parseTranslate(element) {
    var value = element.style.translate || '';
    var parts = value.trim().split(/\s+/);
    var x = parseFloat(parts[0]) || 0;
    var y = parseFloat(parts[1]) || 0;
    return { x: x, y: y };
  }
  function topBlocks() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-pm-block]'));
  }

  /* ---------- Replace an image or a video ---------- */
  var imageChip = el('button', { type: 'button', class: 'pm-ed-image-chip' });
  imageChip.textContent = LABELS.replaceImage || 'Replace image';
  var hoveredImage = null;
  var imageHideTimer = 0;
  function isVideo(element) { return element.hasAttribute('data-pmaker-video-index'); }
  function placeImageChip(image) {
    var rect = image.getBoundingClientRect();
    imageChip.textContent = isVideo(image) ? LABELS.replaceVideo || 'Choose the video' : LABELS.replaceImage || 'Replace image';
    imageChip.style.left = Math.max(4, rect.left + 8) + 'px';
    imageChip.style.top = Math.max(4, rect.top + 8) + 'px';
  }
  imageChip.addEventListener('pointerdown', function (event) { event.stopPropagation(); event.preventDefault(); }, true);
  imageChip.addEventListener('click', function (event) {
    event.stopPropagation();
    event.preventDefault();
    if (hoveredImage) replaceMedia(hoveredImage);
  });
  function replaceMedia(media) {
    // Layout size, without the transforms of an animation in progress.
    var computed = window.getComputedStyle(media);
    var rect = media.getBoundingClientRect();
    post({
      type: isVideo(media) ? 'pmaker:video-replace' : 'pmaker:image-replace',
      imageIndex: Number(media.getAttribute(isVideo(media) ? 'data-pmaker-video-index' : 'data-pmaker-img-index')),
      width: parseFloat(computed.width) || rect.width,
      height: parseFloat(computed.height) || rect.height
    });
  }
  /** The picture or video of an element, when there is no doubt which one. */
  function mediaIn(element) {
    var MEDIA = '[data-pmaker-video-index], [data-pmaker-img-index]';
    if (element.matches(MEDIA)) return element;
    var found = element.querySelectorAll(MEDIA);
    return found.length === 1 ? found[0] : null;
  }

  /* ---------- Arrange mode ---------- */
  var selected = null;
  /**
   * Containers entered, outermost first: the block, then the inner elements
   * opened one by one. A click selects a direct part of the last one (a whole
   * card, not the text under the pointer); a double-click opens that part.
   */
  var scopes = [];
  var drilledAt = -1000;
  var lastPress = { time: -1000, x: 0, y: 0 };
  function blockOf(element) { return element.closest('[data-pm-block]'); }
  function isInner(element) { return scopes.length > 0 && element !== scopes[0] && scopes[0].contains(element); }
  function isSvgPart(element) { return element.namespaceURI === 'http://www.w3.org/2000/svg' && element.localName !== 'svg'; }
  var BUBBLE_SHAPES = /^(circle|ellipse|rect|polygon|path)$/;
  /** Labels written over a shape of a drawing (a number in a bubble): they are siblings in the code, but go with the shape. */
  function riders(element) {
    if (!element || !isSvgPart(element) || !BUBBLE_SHAPES.test(element.localName) || !element.parentNode) return [];
    var box = element.getBoundingClientRect();
    if (!box.width || !box.height) return [];
    // An open line (a route, an arrow) holds nothing, even if a label falls in its box.
    if (/^(path|polygon)$/.test(element.localName) && getComputedStyle(element).fill === 'none') return [];
    return Array.prototype.filter.call(element.parentNode.children, function (other) {
      if (other === element || other.localName !== 'text') return false;
      var r = other.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return r.width && r.width <= box.width * 1.1 && r.height <= box.height * 1.1 &&
        cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom;
    });
  }
  /** The shape a label sits on, if any: a press on the number takes its bubble first. */
  function bubbleOf(element) {
    if (!element || element.localName !== 'text' || !isSvgPart(element) || !element.parentNode) return null;
    var siblings = Array.prototype.slice.call(element.parentNode.children).reverse();
    for (var i = 0; i < siblings.length; i += 1) {
      if (siblings[i] !== element && BUBBLE_SHAPES.test(siblings[i].localName) && riders(siblings[i]).indexOf(element) >= 0) return siblings[i];
    }
    return null;
  }
  /** Moves an element (and the labels over it) to a translate, in its own units. */
  function setTranslate(element, x, y) {
    var labels = riders(element);
    var before = parseTranslate(element);
    element.style.translate = Math.round(x) + 'px ' + Math.round(y) + 'px';
    var after = parseTranslate(element);
    labels.forEach(function (rider) {
      var t = parseTranslate(rider);
      rider.style.translate = Math.round(t.x + after.x - before.x) + 'px ' + Math.round(t.y + after.y - before.y) + 'px';
    });
  }
  function commitMove(element, extra) {
    var labels = riders(element);
    var group = labels.length ? 'move-' + Date.now() + '-' + Math.random() : undefined;
    var first = {};
    for (var key in extra || {}) first[key] = extra[key];
    first.group = group;
    commit(element, first);
    labels.forEach(function (rider) { commit(rider, { group: group }); });
  }
  /** Screen pixels per user unit for a part of a drawing (a CSS translate on it is in user units). */
  function unitScale(element) {
    if (!isSvgPart(element) || !element.parentNode || !element.parentNode.getScreenCTM) return 1;
    var matrix = element.parentNode.getScreenCTM();
    var scale = matrix ? Math.sqrt(matrix.a * matrix.a + matrix.b * matrix.b) : 1;
    return scale > 0 ? scale : 1;
  }
  function opacityOf(element) {
    var value = 1;
    for (var node = element; node && node.nodeType === 1; node = node.parentElement) value *= Number(getComputedStyle(node).opacity || 1);
    return value;
  }
  /** Shows something itself: text, picture, drawing, background or border. */
  function paints(element) {
    if (isSvgPart(element) || /^(img|video|canvas)$/.test(element.localName)) return true;
    if (element.localName === 'svg') return false;
    for (var i = 0; i < element.childNodes.length; i += 1) {
      var node = element.childNodes[i];
      if (node.nodeType === 3 && node.textContent.trim()) return true;
    }
    var style = getComputedStyle(element);
    return !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) || style.backgroundImage !== 'none' || parseFloat(style.borderTopWidth) > 0;
  }
  /** What the person sees under the pointer: ignores empty layers and faint background motifs. */
  function visibleAt(x, y) {
    var all = document.elementsFromPoint(x, y).filter(function (element) {
      return !element.closest('[data-pmaker-editor-ui]') && blockOf(element);
    });
    for (var i = 0; i < all.length; i += 1) if (paints(all[i]) && opacityOf(all[i]) >= 0.2) return all[i];
    // An empty spot of a block selects the block, except in a scene laid over the slide.
    // Only where its content is: the spot a part was moved away from is empty, not the block.
    return all.filter(function (element) {
      return !/^anim-/.test(blockOf(element).getAttribute('data-pm-block')) && holdsPoint(element, x, y);
    })[0] || null;
  }
  /** Whether (x, y) falls within the box of what `element` holds now (its children where they are drawn). */
  function holdsPoint(element, x, y) {
    var box = null;
    for (var i = 0; i < element.children.length; i += 1) {
      var r = element.children[i].getBoundingClientRect();
      if (!r.width || !r.height) continue;
      box = box ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) } : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return !box || (x >= box.left - 8 && x <= box.right + 8 && y >= box.top - 8 && y <= box.bottom + 8);
  }
  /** The direct part of a container that holds `hit`, looking through full-size layers and single wrappers. */
  function partOf(container, hit) {
    while (container !== hit && container.contains(hit)) {
      var part = hit;
      while (part.parentElement !== container) part = part.parentElement;
      var style = getComputedStyle(part);
      if (style.display === 'inline' && !isSvgPart(part) && !/^(svg|img|video|canvas)$/.test(part.localName)) return null;
      var outer = container.getBoundingClientRect();
      var rect = part.getBoundingClientRect();
      var layer = style.display === 'contents' || !rect.width || !rect.height ||
        (rect.width >= outer.width * .85 && rect.height >= outer.height * .85) || container.children.length === 1;
      // A drawing that fills its block is looked through: its groups and shapes are the parts.
      if (part === hit || (part.localName === 'svg' && !layer) || paints(part) || !layer) return bubbleOf(part) || part;
      container = part;
    }
    return null;
  }
  /** Nothing to take here: an empty spot, even inside the box of a block, or the background of the slide. */
  function isEmptySpot(x, y) {
    var hit = visibleAt(x, y);
    if (!hit || !paints(hit) || opacityOf(hit) < .2) return true;
    var size = slideSize();
    var rect = hit.getBoundingClientRect();
    return rect.width >= size.width * .9 && rect.height >= size.height * .9;
  }
  function deselect() {
    if (window.__pmakerText) window.__pmakerText.finish();
    stopPlaying();
    selected = null;
    scopes = [];
    showSelection();
  }
  /** What a press at this point selects, and the containers it is reached through. */
  function pick(x, y) {
    var hit = visibleAt(x, y);
    if (!hit) return null;
    var block = blockOf(hit);
    var path = scopes.slice();
    while (path.length && (path[0] !== block || !path[path.length - 1].contains(hit))) path.pop();
    if (path.length) {
      var part = partOf(path[path.length - 1], hit);
      return part ? { element: part, scopes: path } : { element: path[path.length - 1], scopes: path.slice(0, -1) };
    }
    // An animated scene is a set of separate parts: take the part at once.
    if (/^anim-/.test(block.getAttribute('data-pm-block')) && selected !== block) {
      var piece = partOf(block, hit);
      if (piece && (block.children.length > 1 || piece.parentElement !== block)) return { element: piece, scopes: [block] };
    }
    return { element: block, scopes: [] };
  }
  /** Opens the selected element: selects its part under the pointer. */
  function drill(x, y) {
    var hit = visibleAt(x, y);
    var label = hit && hit.closest ? hit.closest('text') : null;
    if (label && selected && riders(selected).indexOf(label) >= 0) {
      scopes = scopes.concat([selected]);
      selected = label;
      drilledAt = performance.now();
      showSelection();
      return true;
    }
    if (!hit || !selected || !selected.contains(hit)) return false;
    var part = partOf(selected, hit);
    if (!part) return false;
    scopes = scopes.concat([selected]);
    selected = part;
    drilledAt = performance.now();
    showSelection();
    return true;
  }
  function selectContainer() {
    selected = scopes.length ? scopes[scopes.length - 1] : null;
    scopes = scopes.slice(0, -1);
    showSelection();
  }
  function pathInBlock(element, block) {
    var path = [];
    for (var node = element; node !== block; node = node.parentElement) path.unshift(Array.prototype.indexOf.call(node.parentElement.children, node));
    return path;
  }

  /* An element moved out of its container must stay visible: the container may
     cut what leaves it (overflow, clip-path…) or lie under its neighbours. */
  var adjusted = [];
  function adjust(element, property, value) {
    if (!adjusted.some(function (entry) { return entry.element === element && entry.property === property; })) {
      adjusted.push({ element: element, property: property, before: element.style.getPropertyValue(property) });
    }
    element.style.setProperty(property, value);
  }
  function restoreAdjusted() {
    adjusted.forEach(function (entry) {
      if (entry.before) entry.element.style.setProperty(entry.property, entry.before);
      else entry.element.style.removeProperty(entry.property);
    });
    adjusted = [];
  }
  function ancestorsOf(element) {
    var list = [];
    for (var node = element.parentElement; node && node !== document.body && !node.classList.contains('pm-slide'); node = node.parentElement) list.push(node);
    return list;
  }
  /** Elements of the slide that hide `element`, sampled on a grid of 9 points: number of hidden points. */
  function hiddenPoints(element) {
    var rect = element.getBoundingClientRect();
    var size = slideSize();
    var count = 0;
    [.12, .5, .88].forEach(function (fx) {
      [.12, .5, .88].forEach(function (fy) {
        var x = rect.left + rect.width * fx;
        var y = rect.top + rect.height * fy;
        if (x < 0 || y < 0 || x >= size.width || y >= size.height) return;
        var stack = document.elementsFromPoint(x, y).filter(function (other) { return !other.closest('[data-pmaker-editor-ui]'); });
        var own = stack.findIndex(function (other) { return element.contains(other); });
        if (own < 0) return;
        if (stack.slice(0, own).some(function (other) { return !other.contains(element) && paints(other) && opacityOf(other) >= .2; })) count += 1;
      });
    });
    return count;
  }
  /** Whether z-index inside this element is compared only with its own content. */
  function isStackingContext(element) {
    var style = getComputedStyle(element);
    var parent = element.parentElement ? getComputedStyle(element.parentElement).display : '';
    var set = function (value) { return Boolean(value) && value !== 'none' && value !== 'auto' && value !== 'normal'; };
    return /^(fixed|sticky)$/.test(style.position) || (style.zIndex !== 'auto' && (style.position !== 'static' || /flex|grid/.test(parent))) ||
      Number(style.opacity) < 1 || style.isolation === 'isolate' ||
      [style.transform, style.translate, style.rotate, style.scale, style.filter, style.backdropFilter, style.perspective, style.clipPath, style.maskImage, style.mixBlendMode, style.willChange, style.animationName].some(set) ||
      /paint|layout|strict|content/.test(style.contain);
  }
  function raise(element, level) {
    if (getComputedStyle(element).position === 'static') adjust(element, 'position', 'relative');
    adjust(element, 'z-index', String(level));
  }
  function keepVisible(element, hiddenBefore) {
    var ancestors = ancestorsOf(element);
    var rect = element.getBoundingClientRect();
    ancestors.forEach(function (ancestor) {
      var box = ancestor.getBoundingClientRect();
      if (rect.left >= box.left - .5 && rect.top >= box.top - .5 && rect.right <= box.right + .5 && rect.bottom <= box.bottom + .5) return;
      var style = getComputedStyle(ancestor);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') adjust(ancestor, 'overflow', 'visible');
      if (style.clipPath !== 'none') adjust(ancestor, 'clip-path', 'none');
      if (style.maskImage && style.maskImage !== 'none') adjust(ancestor, 'mask-image', 'none');
      if (/paint|strict|content/.test(style.contain)) adjust(ancestor, 'contain', 'none');
    });
    if (hiddenPoints(element) <= hiddenBefore) return;
    var level = 0;
    (document.querySelector('.pm-slide') || document.body).querySelectorAll('*').forEach(function (other) {
      var z = Number(getComputedStyle(other).zIndex);
      if (z > level && z < 100000) level = z;
    });
    if (!isSvgPart(element)) raise(element, level + 1);
    // Each container is raised only if raising what it holds was not enough.
    ancestors.filter(isStackingContext).forEach(function (ancestor) {
      if (!isSvgPart(ancestor) && hiddenPoints(element) > hiddenBefore) raise(ancestor, level + 1);
    });
  }
  function adjustedStyles() {
    return adjusted.map(function (entry) {
      return { path: pathInBlock(entry.element, document.body), tag: entry.element.localName, property: entry.property, value: entry.element.style.getPropertyValue(entry.property) };
    });
  }

  var frameBox = el('div', { class: 'pm-ed-frame' });
  var handle = el('div', { class: 'pm-ed-handle', 'data-handle': 'se' });
  frameBox.appendChild(handle);
  // Width only, height only: every element can be sized freely in both directions.
  var handleE = el('div', { class: 'pm-ed-handle pm-ed-handle-e', 'data-handle': 'e' });
  var handleS = el('div', { class: 'pm-ed-handle pm-ed-handle-s', 'data-handle': 's' });
  frameBox.appendChild(handleE);
  frameBox.appendChild(handleS);
  var grip = el('div', { class: 'pm-ed-grip', title: LABELS.move || 'Drag to move' });
  frameBox.appendChild(grip);
  var hoverBox = el('div', { class: 'pm-ed-hover' });
  var toolbar = el('div', { class: 'pm-ed-toolbar' });
  var guideX = el('div', { class: 'pm-ed-guide pm-ed-guide-x' });
  var guideY = el('div', { class: 'pm-ed-guide pm-ed-guide-y' });
  var ICONS = {
    text: 'M5 7V5h14v2M12 5v14M9 19h6', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
    parent: 'M18 18 7 7M7 14V7h7', step: 'M4 18h5v-5h5V8h6', color: 'M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z', add: 'M12 5v14M5 12h14', motion: 'M13 3 5 14h6l-1 7 8-11h-6z',
    left: 'M4 4v16M8 8h12M8 16h7', center: 'M12 4v16M5 8h14M8 16h8', right: 'M20 4v16M4 8h12M9 16h7',
    top: 'M4 4h16M8 8v12M16 8v7', middle: 'M4 12h16M8 5v14M16 8v8', bottom: 'M4 20h16M8 4v12M16 9v7',
    close: 'M6 6l12 12M18 6L6 18', replace: 'M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4', ai: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', reset: 'M4 5v5h5M4.6 10A8 8 0 1 1 4 14', remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'
  };
  function icon(name) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'pm-ed-icon');
    svg.setAttribute('data-pmaker-editor-ui', '');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
  }
  /** `caption`: the label is written beside the icon, not only in the tooltip. */
  function addTool(name, label, caption, help) {
    var button = el('button', { type: 'button', 'data-tool': name, title: help || label, 'aria-label': label });
    button.appendChild(icon(name === 'align' ? 'left' : name));
    if (caption) button.appendChild(document.createTextNode(label));
    toolbar.appendChild(button);
    return button;
  }
  var parentButton = addTool('parent', LABELS.selectParent || 'Select the containing element');
  function textTool(name, text, label) {
    var button = el('button', { type: 'button', 'data-tool': name, title: label, 'aria-label': label });
    button.textContent = text;
    toolbar.appendChild(button);
    return button;
  }
  var smallerButton = textTool('smaller', 'A\u2212', LABELS.smallerText || 'Smaller text');
  var biggerButton = textTool('bigger', 'A+', LABELS.biggerText || 'Bigger text');
  addTool('step', LABELS.step || 'Step', true, LABELS.stepHelp || 'When this element appears').setAttribute('aria-haspopup', 'true');
  addTool('color', LABELS.color || 'Colour', true).setAttribute('aria-haspopup', 'true');
  addTool('add', LABELS.add || 'Add').setAttribute('aria-haspopup', 'true');
  var replaceButton = addTool('replace', LABELS.replace || 'Replace', true);
  addTool('ai', LABELS.ai || 'AI', true, LABELS.aiHelp || 'Change this block with AI');
  var resetButton = addTool('reset', LABELS.resetPosition || 'Reset position and size');
  addTool('remove', LABELS.remove || 'Delete (Del)');
  addTool('close', LABELS.close || 'Close (Esc)');

  /* ---------- Menus of the toolbar ---------- */
  var menu = el('div', { class: 'pm-ed-menu', role: 'menu' });
  var openedMenu = '';
  function closeMenu() {
    openedMenu = '';
    menu.style.display = 'none';
    toolbar.querySelectorAll('[aria-expanded]').forEach(function (button) { button.removeAttribute('aria-expanded'); });
  }
  function addTitle(text) {
    var title = el('div', { class: 'pm-ed-title' });
    title.textContent = text;
    menu.appendChild(title);
  }
  function addChoice(label, iconName, checked, run) {
    var button = el('button', { type: 'button', role: checked === null ? 'menuitem' : 'menuitemradio' });
    if (checked !== null) button.setAttribute('aria-checked', String(checked));
    if (iconName) button.appendChild(icon(iconName));
    button.appendChild(document.createTextNode(label));
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (selected) run();
    });
    menu.appendChild(button);
  }
  var MENUS = {
    add: function () {
      [['text', LABELS.addText || 'Text'], ['image', LABELS.addImage || 'Image'], ['video', LABELS.addVideo || 'Video']].forEach(function (entry) {
        addChoice(entry[1], entry[0], null, function () {
          closeMenu();
          post(address(selected, { type: 'pmaker:block-insert', kind: entry[0] }));
        });
      });
      return 1;
    },
    align: function () {
      [['left', LABELS.alignLeft || 'Align left'], ['top', LABELS.alignTop || 'Align top'],
        ['center', LABELS.alignCenter || 'Center horizontally'], ['middle', LABELS.alignMiddle || 'Center vertically'],
        ['right', LABELS.alignRight || 'Align right'], ['bottom', LABELS.alignBottom || 'Align bottom']].forEach(function (entry) {
        addChoice(entry[1], entry[0], null, function () { align(entry[0]); openMenu('align'); });
      });
      return 2;
    },
    step: function () {
      var steps = stepValues();
      var step = selected.hasAttribute('data-step') ? parseFloat(selected.getAttribute('data-step')) || 0 : null;
      var alone = step !== null && document.querySelectorAll('[data-step="' + selected.getAttribute('data-step') + '"]').length === 1;
      addChoice(LABELS.withSlide || 'With the slide', '', step === null, function () { setStep(null); });
      steps.forEach(function (value, index) {
        addChoice((LABELS.onClick || 'On click {n}').replace('{n}', String(index + 1)), '', step === value, function () { setStep(value); });
      });
      if (!(alone && step === steps[steps.length - 1])) {
        addChoice((LABELS.onNewClick || 'On a new click ({n})').replace('{n}', String(steps.length + 1)), '', false, function () {
          setStep(Math.floor(steps.length ? steps[steps.length - 1] : 0) + 1);
        });
      }
      return 1;
    },
    color: function () {
      var property = colorProperty(selected);
      addTitle(property === 'color' ? (LABELS.textColor || 'Text colour') : (LABELS.backgroundColor || 'Background colour'));
      var row = el('div', { class: 'pm-ed-swatches' });
      COLORS.forEach(function (value) {
        var swatch = el('button', { type: 'button', class: 'pm-ed-swatch', title: value, 'aria-label': value });
        swatch.style.background = value;
        swatch.addEventListener('click', function (event) {
          event.preventDefault();
          event.stopPropagation();
          if (selected) setColor(value);
        });
        row.appendChild(swatch);
      });
      var custom = el('input', { type: 'color', class: 'pm-ed-swatch pm-ed-color-input', title: LABELS.otherColor || 'Other colour' });
      custom.addEventListener('input', function () { if (selected) setColor(custom.value); });
      row.appendChild(custom);
      menu.appendChild(row);
      addChoice(LABELS.defaultColor || 'Default colour', '', null, function () { setColor(''); });
      return 1;
    }
  };
  var COLORS = ['var(--pm-text)', 'var(--pm-accent)', 'var(--pm-muted)', 'var(--pm-surface)', 'var(--pm-bg)', '#ffffff', '#111111', '#e5484d', '#f5a524', '#30a46c', '#0090ff', '#8e4ec6'];
  /** A text takes a text colour, any other element a background colour. */
  function colorProperty(element) {
    return textIn(element) === element || element.hasAttribute('data-pmaker-text-index') ? 'color' : 'background-color';
  }
  function setColor(value) {
    var target = selected;
    var property = colorProperty(target);
    if (value) target.style.setProperty(property, value); else target.style.removeProperty(property);
    commit(target, { styles: [{ path: pathInBlock(target, document.body), tag: target.localName, property: property, value: value }] });
    showSelection();
  }
  function openMenu(name) {
    closeMenu();
    openedMenu = name;
    menu.textContent = '';
    menu.style.setProperty('--columns', String(MENUS[name]()));
    menu.style.display = 'grid';
    var button = toolbar.querySelector('[data-tool="' + name + '"]');
    button.setAttribute('aria-expanded', 'true');
    var rect = button.getBoundingClientRect();
    var size = slideSize();
    var top = rect.bottom + 6;
    if (top + menu.offsetHeight > size.height - 4 && rect.top - menu.offsetHeight - 6 >= 4) top = rect.top - menu.offsetHeight - 6;
    menu.style.top = Math.max(4, Math.min(top, size.height - menu.offsetHeight - 4)) + 'px';
    menu.style.left = Math.max(4, Math.min(rect.left, size.width - menu.offsetWidth - 4)) + 'px';
  }
  menu.addEventListener('pointerdown', function (event) { event.stopPropagation(); }, true);

  /* ---------- Animation of an element ---------- */
  function ownAnimation(element) {
    return getComputedStyle(element).animationName.split(',').some(function (name) { return !/^(none|pm-k-step-reveal|pm-m-.*)$/.test(name.trim()); });
  }
  function stepValues() {
    var values = [];
    document.querySelectorAll('[data-step]').forEach(function (element) {
      var value = parseFloat(element.getAttribute('data-step')) || 0;
      if (values.indexOf(value) < 0) values.push(value);
    });
    return values.sort(function (a, b) { return a - b; });
  }
  var playing = null;
  var playTimer = 0;
  function stopPlaying() {
    window.clearTimeout(playTimer);
    if (playing) playing.removeAttribute('data-pmaker-playing');
    playing = null;
  }
  function play(element) {
    stopPlaying();
    void element.getBoundingClientRect(); // restarts the animation
    playing = element;
    element.setAttribute('data-pmaker-playing', '');
    playTimer = window.setTimeout(stopPlaying, /float|pulse/.test(element.getAttribute('data-pm-motion')) ? 5000 : 1000);
  }
  function setMotion(value) {
    var element = selected;
    stopPlaying();
    element.removeAttribute('data-pm-motion');
    // "None" is written only to stop an animation of the slide itself.
    var motion = value === 'none' && !ownAnimation(element) ? null : value;
    if (motion) element.setAttribute('data-pm-motion', motion);
    if (motion && motion !== 'none') play(element);
    post(address(element, { type: 'pmaker:block-motion', motion: motion }));
  }
  function setStep(value) {
    closeMenu();
    post(address(selected, { type: 'pmaker:block-motion', step: value }));
  }

  /* ---------- Writing in a text ---------- */
  /** The text under the pointer, or the only text of the element. */
  function textIn(element, x, y) {
    if (x !== undefined) {
      var hit = visibleAt(x, y);
      var text = hit && hit.closest('[data-pmaker-text-index]');
      return text && blockOf(text) === blockOf(element) ? text : null;
    }
    if (element.hasAttribute('data-pmaker-text-index')) return element;
    var texts = element.querySelectorAll('[data-pmaker-text-index]');
    return texts.length && Array.prototype.every.call(texts, function (other) { return texts[0].contains(other); }) ? texts[0] : null;
  }
  function editText(text, point) {
    if (!window.__pmakerText) return;
    // The text stays selected afterwards; words in a sentence cannot be moved.
    var element = blockOf(text) ? text : null;
    while (element && !element.hasAttribute('data-pm-block') && getComputedStyle(element).display === 'inline') element = element.parentElement;
    if (element !== selected) {
      selected = element;
      scopes = !element || element.hasAttribute('data-pm-block') ? [] : [blockOf(element)];
    }
    stopPlaying();
    window.__pmakerText.edit(text, point);
    showSelection();
  }
  function editedText() { return window.__pmakerText ? window.__pmakerText.active() : null; }
  var typing = false;
  document.addEventListener('pmaker:text-done', function () { typing = false; if (tool === 'arrange') showSelection(); });
  // It comes back as soon as the mouse moves.
  document.addEventListener('pointermove', function (event) {
    if (!typing || Math.abs(event.movementX) + Math.abs(event.movementY) < 2) return;
    typing = false;
    showSelection();
  });
  document.addEventListener('input', function () {
    if (tool !== 'arrange' || !editedText()) return;
    typing = true;
    showSelection();
  });

  /** Outlines what a click would select. */
  function showHover(event) {
    var found = !idle() && !(event.target instanceof Element && event.target.closest('[data-pmaker-editor-ui]')) ? pick(event.clientX, event.clientY) : null;
    // Inside the selection, outline what the next click selects: the part below.
    if (found && found.element === selected) {
      var under = visibleAt(event.clientX, event.clientY);
      var part = under && selected.contains(under) && selected !== under ? partOf(selected, under) : null;
      if (part) found = { element: part, scopes: scopes.concat([selected]) };
    }
    hoverBox.style.display = found && found.element !== selected ? 'block' : 'none';
    if (!found) return;
    var rect = found.element.getBoundingClientRect();
    hoverBox.style.left = rect.left + 'px';
    hoverBox.style.top = rect.top + 'px';
    hoverBox.style.width = rect.width + 'px';
    hoverBox.style.height = rect.height + 'px';
  }

  function showSelection() {
    closeMenu();
    hoverBox.style.display = 'none';
    var visible = !idle() && selected && document.contains(selected);
    frameBox.style.display = toolbar.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    // Out of the way while the text is being typed or the element moved.
    toolbar.style.display = typing || (drag && drag.moved) ? 'none' : 'flex';
    // A shape of a drawing moves but is not resized with a CSS width.
    handle.style.display = handleE.style.display = handleS.style.display = editedText() || isSvgPart(selected) ? 'none' : '';
    // Only when the selection is itself a text, not a block that holds one.
    var hasText = textIn(selected) === selected || selected.hasAttribute('data-pmaker-text-index');
    smallerButton.style.display = biggerButton.style.display = hasText ? '' : 'none';
    if (hasText) smallerButton.title = (LABELS.smallerText || 'Smaller text') + ' (' + Math.round(parseFloat(getComputedStyle(selected).fontSize)) + ' px)';
    replaceButton.style.display = mediaIn(selected) ? '' : 'none';
    resetButton.style.display = selected.style.translate || selected.style.width || selected.style.height ? '' : 'none';
    var rect = selected.getBoundingClientRect();
    frameBox.style.left = rect.left + 'px';
    frameBox.style.top = rect.top + 'px';
    frameBox.style.width = rect.width + 'px';
    frameBox.style.height = rect.height + 'px';
    // Under the frame, so that it never covers a text; inside it at the bottom of the slide.
    grip.style.bottom = rect.bottom + grip.offsetHeight + 8 > slideSize().height ? '4px' : '-2.5em';
    var inner = isInner(selected);
    parentButton.style.display = inner ? '' : 'none';
    toolbar.style.left = '4px'; // measured on the full width
    var height = toolbar.offsetHeight;
    var top = rect.top - height - 8;
    if (top < 4) top = Math.min(rect.bottom + 12, slideSize().height - height - 4);
    toolbar.style.top = top + 'px';
    toolbar.style.left = Math.max(4, Math.min(slideSize().width - toolbar.offsetWidth - 4, rect.left)) + 'px';
  }

  function contentBox() {
    // An inner element is aligned in its block, a block in the slide.
    var slide = selected && isInner(selected) ? scopes[scopes.length - 1] : document.querySelector('.pm-slide') || document.body;
    var style = getComputedStyle(slide);
    var rect = slide.getBoundingClientRect();
    return {
      left: rect.left + (parseFloat(style.paddingLeft) || 0),
      right: rect.right - (parseFloat(style.paddingRight) || 0),
      top: rect.top + (parseFloat(style.paddingTop) || 0),
      bottom: rect.bottom - (parseFloat(style.paddingBottom) || 0)
    };
  }

  /** Completes a message with the place of the element in the slide. */
  function address(element, message) {
    message.blockId = blockOf(element).getAttribute('data-pm-block');
    if (!element.hasAttribute('data-pm-block')) {
      message.path = pathInBlock(element, blockOf(element));
      message.tag = element.localName;
    }
    return message;
  }

  function commit(element, extra) {
    var translate = parseTranslate(element);
    var message = address(element, {
      type: 'pmaker:block-arrange',
      translateX: Math.round(translate.x),
      translateY: Math.round(translate.y)
    });
    if (element.style.width) message.width = Math.round(parseFloat(element.style.width));
    if (element.style.height) message.height = Math.round(parseFloat(element.style.height));
    if (extra && extra.reset) message.reset = true;
    if (extra && extra.remove) message.remove = true;
    if (extra && extra.styles && extra.styles.length) message.styles = extra.styles;
    if (extra && extra.group) message.group = extra.group;
    post(message);
  }

  function removeSelected() {
    var element = selected;
    if (!element) return;
    commit(element, { remove: true });
    element.remove();
    selectContainer();
  }

  toolbar.addEventListener('pointerdown', function (event) { event.stopPropagation(); }, true);
  toolbar.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-tool]') : null;
    if (!button || !selected) return;
    event.preventDefault();
    event.stopPropagation();
    var kind = button.getAttribute('data-tool');
    if (kind === 'close') { deselect(); return; }
    if (kind === 'parent') {
      selectContainer();
      return;
    }
    if (MENUS[kind]) {
      if (openedMenu === kind) closeMenu(); else openMenu(kind);
      return;
    }
    if (kind === 'replace') { replaceMedia(mediaIn(selected)); return; }
    if (kind === 'ai') { post({ type: 'pmaker:block-ai', blockId: blockOf(selected).getAttribute('data-pm-block') }); return; }
    if (kind === 'remove') { removeSelected(); return; }
    if (kind === 'smaller' || kind === 'bigger') { resizeText(kind === 'bigger' ? 1 : -1); return; }
    if (kind === 'reset') {
      ['translate', 'width', 'height', 'flex', 'max-width', 'max-height', 'aspect-ratio'].forEach(function (property) { selected.style.removeProperty(property); });
      commit(selected, { reset: true });
      showSelection();
    }
  });

  /** A−/A+: the size is written on the element, and wins over the presentation rules. */
  function resizeText(direction) {
    var target = selected;
    var current = parseFloat(getComputedStyle(target).fontSize) || 16;
    var step = current >= 40 ? 4 : 2;
    var next = Math.max(8, Math.min(200, Math.round(current + direction * step)));
    target.style.setProperty('font-size', next + 'px', 'important');
    commit(target, { styles: [{ path: pathInBlock(target, document.body), tag: target.localName, property: 'font-size', value: next + 'px !important' }] });
    showSelection();
  }
  /** A size set by hand wins over flex, max sizes and aspect ratios. */
  function freeSize(element) {
    adjust(element, 'flex', 'none');
    adjust(element, 'max-width', 'none');
    adjust(element, 'max-height', 'none');
    adjust(element, 'aspect-ratio', 'auto');
  }

  function align(kind) {
    var rect = selected.getBoundingClientRect();
    var box = contentBox();
    var translate = parseTranslate(selected);
    var dx = 0;
    var dy = 0;
    if (kind === 'left') dx = box.left - rect.left;
    if (kind === 'right') dx = box.right - rect.right;
    if (kind === 'center') dx = (box.left + box.right) / 2 - (rect.left + rect.right) / 2;
    if (kind === 'top') dy = box.top - rect.top;
    if (kind === 'bottom') dy = box.bottom - rect.bottom;
    if (kind === 'middle') dy = (box.top + box.bottom) / 2 - (rect.top + rect.bottom) / 2;
    var hiddenBefore = hiddenPoints(selected);
    var unit = unitScale(selected);
    setTranslate(selected, translate.x + dx / unit, translate.y + dy / unit);
    keepVisible(selected, hiddenBefore);
    commitMove(selected, { styles: adjustedStyles() });
    adjusted = [];
    showSelection();
  }

  var drag = null;
  function snapLines(exclude) {
    var size = slideSize();
    var box = contentBox();
    var xs = [0, size.width / 2, size.width, box.left, box.right];
    var ys = [0, size.height / 2, size.height, box.top, box.bottom];
    var others = isInner(exclude)
      ? [scopes[0]].concat(Array.prototype.slice.call(exclude.parentElement.children))
      : topBlocks();
    others.forEach(function (block) {
      if (block === scopes[0] && isInner(exclude)) {
        var frame = block.getBoundingClientRect();
        xs.push(frame.left, (frame.left + frame.right) / 2, frame.right);
        ys.push(frame.top, (frame.top + frame.bottom) / 2, frame.bottom);
        return;
      }
      if (block === exclude || exclude.contains(block) || block.contains(exclude)) return;
      var rect = block.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      xs.push(rect.left, (rect.left + rect.right) / 2, rect.right);
      ys.push(rect.top, (rect.top + rect.bottom) / 2, rect.bottom);
    });
    return { xs: xs, ys: ys };
  }
  function nearest(values, lines) {
    var best = null;
    values.forEach(function (value, which) {
      lines.forEach(function (line) {
        var distance = line - value;
        if (Math.abs(distance) <= SNAP && (!best || Math.abs(distance) < Math.abs(best.delta))) best = { delta: distance, line: line, which: which };
      });
    });
    return best;
  }

  /** A quiz, a field…: used as in the presentation once its block is selected. */
  function usesControl(target) {
    return Boolean(selected && blockOf(target) === blockOf(selected) &&
      target.closest('[data-pmaker-interactive],[data-interactive],input,select,textarea,summary'));
  }

  document.addEventListener('pointerdown', function (event) {
    if (idle() || event.button !== 0) return;
    var target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[data-pmaker-editor-ui]') && !target.closest('.pm-ed-handle, .pm-ed-grip')) return;
    if (editedText()) {
      if (editedText().contains(target)) return;
      window.__pmakerText.finish();
    }
    stopPlaying();
    if (usesControl(target)) return;
    var resizing = Boolean(target.closest('.pm-ed-handle'));
    var axes = resizing ? target.closest('.pm-ed-handle').getAttribute('data-handle') : '';
    var gripped = Boolean(target.closest('.pm-ed-grip'));
    event.preventDefault();
    event.stopPropagation();
    // preventDefault keeps the focus outside the slide: arrows and Esc need it here.
    window.focus();
    // (pointerdown carries no click count, so the delay is measured here.)
    var twice = event.timeStamp - lastPress.time < 450 && Math.abs(event.clientX - lastPress.x) + Math.abs(event.clientY - lastPress.y) < 8;
    lastPress = { time: event.timeStamp, x: event.clientX, y: event.clientY };
    var found = resizing || gripped ? { element: selected, scopes: scopes } : pick(event.clientX, event.clientY);
    // With something selected, a click elsewhere first closes its toolbar.
    if (found && !resizing && !gripped && selected && !selected.contains(target) && !scopes.some(function (scope) { return scope === found.element; }) &&
      isEmptySpot(event.clientX, event.clientY)) found = null;
    if (!found) {
      selected = null;
      scopes = [];
      showSelection();
      // Slides made without blocks: their texts can be edited all the same.
      var loose = target.closest('[data-pmaker-text-index]');
      if (loose) editText(loose, { x: event.clientX, y: event.clientY });
      return;
    }
    var wasSelected = found.element === selected;
    selected = found.element;
    scopes = found.scopes;
    var block = selected;
    var rect = block.getBoundingClientRect();
    drag = {
      block: block,
      resizing: resizing,
      resizeX: axes === 'se' || axes === 'e',
      resizeY: axes === 'se' || axes === 's',
      gripped: gripped,
      startX: event.clientX,
      startY: event.clientY,
      translate: parseTranslate(block),
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      lines: snapLines(block),
      hidden: hiddenPoints(block),
      moved: false,
      wasSelected: wasSelected,
      twice: twice
    };
    showSelection();
  }, true);

  document.addEventListener('pointermove', function (event) {
    if (editedText()) return;
    if (!drag) { showHover(event); return; }
    var dx = event.clientX - drag.startX;
    var dy = event.clientY - drag.startY;
    // A click is never perfectly still.
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    imageChip.style.display = 'none';
    guideX.style.display = guideY.style.display = 'none';
    if (drag.resizing) {
      if (drag.resizeX) {
        var width = Math.max(16, drag.rect.width + dx);
        var snapW = nearest([drag.rect.left + width], drag.lines.xs);
        if (snapW && !event.altKey) { width += snapW.delta; showGuide(guideX, snapW.line, true); }
        drag.block.style.width = Math.round(width) + 'px';
      }
      if (drag.resizeY) {
        var height = Math.max(12, drag.rect.height + dy);
        var snapH = nearest([drag.rect.top + height], drag.lines.ys);
        if (snapH && !event.altKey) { height += snapH.delta; showGuide(guideY, snapH.line, false); }
        drag.block.style.height = Math.round(height) + 'px';
      }
    } else {
      var left = drag.rect.left + dx;
      var top = drag.rect.top + dy;
      if (!event.altKey) {
        var snapX = nearest([left, left + drag.rect.width / 2, left + drag.rect.width], drag.lines.xs);
        if (snapX) { dx += snapX.delta; showGuide(guideX, snapX.line, true); }
        var snapY = nearest([top, top + drag.rect.height / 2, top + drag.rect.height], drag.lines.ys);
        if (snapY) { dy += snapY.delta; showGuide(guideY, snapY.line, false); }
      }
      var unit = unitScale(drag.block);
      setTranslate(drag.block, drag.translate.x + dx / unit, drag.translate.y + dy / unit);
    }
    restoreAdjusted();
    if (drag.resizing) freeSize(drag.block);
    keepVisible(drag.block, drag.hidden);
    showSelection();
  }, true);

  function showGuide(guide, position, vertical) {
    guide.style.display = 'block';
    if (vertical) guide.style.left = position + 'px';
    else guide.style.top = position + 'px';
  }

  document.addEventListener('pointerup', function () {
    if (!drag) return;
    var finished = drag;
    drag = null;
    guideX.style.display = guideY.style.display = 'none';
    if (finished.moved) {
      showSelection();
      commitMove(finished.block, { styles: adjustedStyles() });
      adjusted = [];
    }
    else if (!finished.resizing && !finished.gripped) {
      // Outside in: the first click selects the outermost element, each new click
      // on it selects the element below the pointer, down to the text itself,
      // which a last click opens for writing.
      if (!finished.wasSelected) return;
      if (selected.localName === 'video') {
        if (selected.paused) selected.play().catch(function () {}); else selected.pause();
        return;
      }
      if (performance.now() - drilledAt <= 250) return;
      if (drill(finished.startX, finished.startY)) return;
      var text = textIn(selected, finished.startX, finished.startY);
      if (text) { editText(text, { x: finished.startX, y: finished.startY }); return; }
      if (isEmptySpot(finished.startX, finished.startY)) deselect();
    }
  }, true);

  document.addEventListener('click', function (event) {
    if (!idle() && !(event.target instanceof Element && (event.target.closest('[data-pmaker-editor-ui]') || usesControl(event.target)))) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  document.addEventListener('keydown', function (event) {
    if (idle() || event.defaultPrevented || editedText()) return;
    if (event.target instanceof Element && event.target.closest('input,select,textarea')) return;
    // The editor's own shortcuts do not reach it while the slide has the focus.
    var key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault();
      post({ type: 'pmaker:history', direction: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
      return;
    }
    if (!selected) return;
    var step = event.shiftKey ? 10 : 1;
    var delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (event.key === 'Escape') { deselect(); event.stopImmediatePropagation(); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopImmediatePropagation(); removeSelected(); return; }
    if (event.key === 'Enter' && textIn(selected)) { event.preventDefault(); event.stopImmediatePropagation(); editText(textIn(selected)); return; }
    if (!delta) return;
    stopPlaying();
    event.preventDefault();
    event.stopImmediatePropagation();
    var translate = parseTranslate(selected);
    if (selected.__pmHidden === undefined) selected.__pmHidden = hiddenPoints(selected);
    var unit = unitScale(selected);
    setTranslate(selected, translate.x + delta[0] / unit, translate.y + delta[1] / unit);
    showSelection();
    window.clearTimeout(selected.__pmNudge);
    var element = selected;
    selected.__pmNudge = window.setTimeout(function () {
      keepVisible(element, element.__pmHidden);
      commitMove(element, { styles: adjustedStyles() });
      adjusted = [];
      element.__pmHidden = undefined;
    }, 350);
  }, true);

  /* ---------- Hit tests for annotations ---------- */
  function blocksIn(rect) {
    var found = [];
    topBlocks().forEach(function (block) {
      var box = block.getBoundingClientRect();
      if (!box.width || !box.height) return;
      var overlapX = Math.min(box.right, rect.x + rect.w) - Math.max(box.left, rect.x);
      var overlapY = Math.min(box.bottom, rect.y + rect.h) - Math.max(box.top, rect.y);
      if (overlapX <= 0 || overlapY <= 0) return;
      // Keep the innermost blocks only.
      found = found.filter(function (other) { return !block.contains(other.element) || block === other.element; });
      if (found.some(function (other) { return other.element.contains(block); })) {
        found = found.filter(function (other) { return !other.element.contains(block); });
      }
      found.push({ element: block });
    });
    if (!found.length) {
      var point = document.elementFromPoint(rect.x + rect.w / 2, rect.y + rect.h / 2);
      var block = point && point.closest ? point.closest('[data-pm-block]') : null;
      if (block) found.push({ element: block });
    }
    return found.map(function (entry) {
      var clone = entry.element.cloneNode(true);
      clone.querySelectorAll('[data-pmaker-text-index],[data-pmaker-img-index],[data-pmaker-video-index],[data-pmaker-media]').forEach(function (node) {
        node.removeAttribute('data-pmaker-video-index');
        node.removeAttribute('data-pmaker-media');
        node.removeAttribute('data-pmaker-text-index');
        node.removeAttribute('data-pmaker-img-index');
      });
      clone.removeAttribute('data-pmaker-text-index');
      clone.removeAttribute('data-pmaker-img-index');
      var html = clone.outerHTML;
      return { id: entry.element.getAttribute('data-pm-block'), html: html.length > 4000 ? html.slice(0, 4000) + '…' : html };
    });
  }

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'pmaker:ui-scale') {
      // The slide is shown reduced: the toolbar keeps a readable size on screen.
      document.documentElement.style.setProperty('--pm-ui', String(Math.max(1, Math.min(3, 1 / message.scale))));
      showSelection();
    } else if (message.type === 'pmaker:text-shift') {
      // A text now holds more or fewer elements: the next ones change number.
      document.querySelectorAll('[data-pmaker-text-index]').forEach(function (element) {
        var index = Number(element.getAttribute('data-pmaker-text-index'));
        if (index > message.last) element.setAttribute('data-pmaker-text-index', String(index + message.delta));
        else if (index > message.index) element.removeAttribute('data-pmaker-text-index');
      });
    } else if (message.type === 'pmaker:set-tool') {
      tool = message.tool === 'annotate' ? 'annotate' : 'arrange';
      document.body.toggleAttribute('data-pmaker-arranging', tool === 'arrange');
      document.body.toggleAttribute('data-pmaker-annotating', tool === 'annotate');
      if (tool !== 'arrange') { selected = null; scopes = []; }
      if (tool === 'arrange' && message.select) {
        var root = topBlocks().filter(function (block) { return block.getAttribute('data-pm-block') === message.select.blockId; })[0] || null;
        selected = root;
        (message.select.path || []).forEach(function (index) { selected = selected && selected.children[index]; });
        scopes = selected && selected !== root ? [root] : [];
        window.focus();
        if (selected && message.select.edit) window.setTimeout(function () {
          var text = selected && textIn(selected);
          if (text) editText(text);
        }, 50);
      }
      imageChip.style.display = 'none';
      showSelection();
    } else if (message.type === 'pmaker:deselect') {
      if (tool === 'arrange' && (selected || editedText())) deselect();
    } else if (message.type === 'pmaker:media' && Array.isArray(message.files)) {
      message.files.forEach(function (file) {
        document.querySelectorAll('[data-pmaker-media]').forEach(function (element) {
          if (element.getAttribute('data-pmaker-media') !== file.path) return;
          element.src = URL.createObjectURL(file.blob);
          if (element.localName === 'source') element.parentElement.load();
        });
      });
    } else if (message.type === 'pmaker:hit-test' && Array.isArray(message.rects)) {
      post({ type: 'pmaker:hit-result', requestId: message.requestId, results: message.rects.map(blocksIn) });
    }
  });

  function start() {
    document.body.appendChild(imageChip);
    document.body.appendChild(hoverBox);
    document.body.appendChild(frameBox);
    document.body.appendChild(toolbar);
    document.body.appendChild(menu);
    document.body.appendChild(guideX);
    document.body.appendChild(guideY);
    imageChip.style.display = 'none';
    showSelection();
    document.addEventListener('pointermove', function (event) {
      if (idle() || drag || editedText()) return;
      var target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target === imageChip) { window.clearTimeout(imageHideTimer); return; }
      // Also under a layer of the slide laid over it.
      var image = document.elementsFromPoint(event.clientX, event.clientY).map(function (element) {
        return element.closest('[data-pmaker-video-index], [data-pmaker-img-index]');
      }).filter(Boolean)[0];
      if (image) {
        window.clearTimeout(imageHideTimer);
        hoveredImage = image;
        imageChip.style.display = 'block';
        placeImageChip(image);
      } else if (hoveredImage) {
        window.clearTimeout(imageHideTimer);
        imageHideTimer = window.setTimeout(function () { imageChip.style.display = 'none'; hoveredImage = null; }, 250);
      }
    });
    window.addEventListener('resize', showSelection);
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
