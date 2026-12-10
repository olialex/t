<script lang="ts">
  import { onMount } from 'svelte';
  import type { HeroConfig, ThemeConfig } from '../types.ts';
  import Icon from './Icon.svelte';
  import { splitHighlight } from '../lib/format.ts';
  import { makeUrls } from '../lib/urls.ts';
  import {
    HERO_AUTOPLAY_MS,
    resolveHeroSlides,
    resolveSlideTargets,
    resolveSwipeDirection,
    slideVisualVars,
  } from '../lib/hero.ts';

  let {
    hero: initialHero,
    theme: initialTheme,
    base,
  }: {
    hero: HeroConfig;
    theme: ThemeConfig;
    base: string;
  } = $props();

  let live = $state<{ hero: HeroConfig; theme: ThemeConfig } | null>(null);
  const hero = $derived(live?.hero ?? initialHero);
  const theme = $derived(live?.theme ?? initialTheme);
  const urls = $derived(makeUrls(base));
  const slides = $derived(resolveHeroSlides(hero));
  const hasMultiple = $derived(slides.length > 1);

  // `visualIndex` incluye el clon final (índice `slides.length`) para bucle infinito continuo hacia adelante.
  let visualIndex = $state(0);
  let animate = $state(true);
  let interacted = $state(false);
  let reducedMotion = $state(false);
  let trackEl: HTMLElement | undefined = $state();

  const logicalIndex = $derived(slides.length ? visualIndex % slides.length : 0);

  // Frames renderizados: slides reales + clon del slide 0 cuando hay más de 1 slide
  const frames = $derived(
    hasMultiple
      ? [...slides.map((s, idx) => ({ slide: s, idx, isClone: false })), { slide: slides[0]!, idx: 0, isClone: true }]
      : slides.map((s, idx) => ({ slide: s, idx, isClone: false })),
  );

  let timer: number | undefined;
  let snapTimer: number | undefined;

  function clearTimers() {
    if (timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
    if (snapTimer !== undefined) {
      window.clearTimeout(snapTimer);
      snapTimer = undefined;
    }
  }

  function stopAutoplay() {
    if (!interacted) interacted = true;
    if (timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  }

  function snapToStartIfNeeded() {
    if (!hasMultiple || visualIndex < slides.length) return;
    animate = false;
    visualIndex = 0;
    requestAnimationFrame(() => {
      void trackEl?.offsetWidth;
      animate = true;
    });
  }

  function step(delta: -1 | 1, byUser = true) {
    if (!hasMultiple) return;
    if (byUser) stopAutoplay();
    window.clearTimeout(snapTimer);

    if (delta > 0) {
      if (visualIndex >= slides.length) {
        animate = false;
        visualIndex = 0;
        void trackEl?.offsetWidth;
      }
      animate = true;
      visualIndex += 1;
      if (visualIndex === slides.length) {
        snapTimer = window.setTimeout(snapToStartIfNeeded, reducedMotion ? 20 : 540);
      }
    } else {
      if (visualIndex <= 0) {
        animate = false;
        visualIndex = slides.length;
        void trackEl?.offsetWidth;
        requestAnimationFrame(() => {
          animate = true;
          visualIndex = slides.length - 1;
        });
      } else {
        animate = true;
        visualIndex -= 1;
      }
    }
  }

  function goTo(index: number) {
    if (!slides.length) return;
    stopAutoplay();
    window.clearTimeout(snapTimer);
    if (visualIndex >= slides.length) {
      animate = false;
      visualIndex = 0;
      void trackEl?.offsetWidth;
    }
    animate = true;
    visualIndex = Math.max(0, Math.min(slides.length - 1, index));
  }

  function startAutoplay() {
    if (timer !== undefined) window.clearInterval(timer);
    if (!hasMultiple || interacted || reducedMotion) return;
    timer = window.setInterval(() => {
      if (document.hidden) return;
      step(1, false);
    }, HERO_AUTOPLAY_MS);
  }

  // Gestos táctiles / arrastre horizontal interactivo para móvil y escritorio
  let dragActive = false;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragLastX = 0;
  let dragLastY = 0;
  let dragMoved = false;
  let dragOffset = $state(0);
  let blockClick = false;
  let shellEl: HTMLElement | undefined = $state();

  function onPointerDown(e: PointerEvent) {
    if (!hasMultiple || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement | null)?.closest('.hero-arrow, .hero-dot')) return;
    window.clearTimeout(snapTimer);
    dragActive = true;
    dragPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    dragMoved = false;
    dragOffset = 0;
  }

  function onPointerMove(e: PointerEvent) {
    if (!hasMultiple || !dragActive || (dragPointerId !== null && e.pointerId !== dragPointerId)) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;

    if (!dragMoved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        // Desplazamiento vertical: soltamos el gesto horizontal para no trabar el scroll.
        dragActive = false;
        dragPointerId = null;
        dragOffset = 0;
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
        dragMoved = true;
        stopAutoplay();
        animate = false;
        if (dx > 0 && visualIndex === 0) {
          visualIndex = slides.length;
          void trackEl?.offsetWidth;
        }
        try {
          shellEl?.setPointerCapture(e.pointerId);
        } catch {
          // Algunos navegadores ignoran captura en enlaces hijos.
        }
      }
    }

    if (dragMoved) {
      dragOffset = dx;
    }
  }

  function finishDrag(cancelled = false) {
    if (!dragActive) return;
    const dx = dragLastX - dragStartX;
    const dy = dragLastY - dragStartY;
    const wasMoved = dragMoved;
    const capturedId = dragPointerId;

    dragActive = false;
    dragPointerId = null;
    dragMoved = false;
    dragOffset = 0;
    animate = true;

    if (capturedId !== null) {
      try {
        if (shellEl?.hasPointerCapture(capturedId)) shellEl.releasePointerCapture(capturedId);
      } catch {
        // Ignorar si ya fue liberado.
      }
    }

    if (wasMoved) {
      blockClick = true;
      window.setTimeout(() => {
        blockClick = false;
      }, 260);
    }

    if (!hasMultiple) return;
    const dir = resolveSwipeDirection(dx, dy);
    if (!cancelled && wasMoved && dir !== 0) {
      step(dir, true);
    } else if (wasMoved && visualIndex >= slides.length) {
      snapTimer = window.setTimeout(snapToStartIfNeeded, reducedMotion ? 20 : 540);
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
    finishDrag(e.type === 'pointercancel');
  }

  function onSlideLinkClick(e: MouseEvent) {
    if (blockClick) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    stopAutoplay();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!hasMultiple) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1, true);
    }
  }

  function styleAttr(vars: ReturnType<typeof slideVisualVars>): string {
    return Object.entries(vars)
      .map(([k, v]) => `${k}:${v}`)
      .join(';');
  }

  $effect(() => {
    const count = slides.length;
    if (visualIndex >= count && count > 0 && visualIndex !== count) {
      animate = false;
      visualIndex = 0;
    }
    if (!interacted && count > 1 && !reducedMotion) {
      startAutoplay();
    } else if (count <= 1 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  });

  onMount(() => {
    const early = (window as unknown as { __listoHeroConfig?: { hero: HeroConfig; theme: ThemeConfig } }).__listoHeroConfig;
    if (early) live = early;

    const onHeroConfig = (e: Event) => {
      live = (e as CustomEvent<{ hero: HeroConfig; theme: ThemeConfig }>).detail;
    };
    const onSelectSlide = (e: Event) => {
      const idx = Number((e as CustomEvent<{ index: number }>).detail?.index);
      if (Number.isFinite(idx)) goTo(idx);
    };
    window.addEventListener('listo:hero-config', onHeroConfig);
    window.addEventListener('listo:hero-slide', onSelectSlide);

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mq.matches;
    const onMq = () => {
      reducedMotion = mq.matches;
      if (reducedMotion) clearTimers();
      else startAutoplay();
    };
    mq.addEventListener('change', onMq);

    startAutoplay();

    return () => {
      clearTimers();
      window.removeEventListener('listo:hero-config', onHeroConfig);
      window.removeEventListener('listo:hero-slide', onSelectSlide);
      mq.removeEventListener('change', onMq);
    };
  });
</script>

<section
  class="hero hero--slider"
  aria-roledescription={hasMultiple ? 'carrusel' : undefined}
  aria-label="Portada destacada"
  data-section="hero"
  data-autoplay={hasMultiple ? (interacted || reducedMotion ? 'stopped' : 'running') : 'single'}
  data-active-slide={logicalIndex}
>
  <div class="container">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={shellEl}
      class="hero-shell"
      role="region"
      aria-label="Promociones principales"
      tabindex={hasMultiple ? 0 : undefined}
      onkeydown={onKeyDown}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
    >
      <div class="hero-viewport">
        <div
          bind:this={trackEl}
          class="hero-track"
          class:no-animate={!animate}
          style:transform={`translate3d(calc(-${visualIndex * 100}% + ${dragOffset}px), 0, 0)`}
          ontransitionend={(e) => {
            if (e.target === trackEl && e.propertyName === 'transform') snapToStartIfNeeded();
          }}
        >
          {#each frames as frame, frameIndex (`${frame.slide.id}-${frame.isClone ? 'clone' : frameIndex}`)}
            {@const slide = frame.slide}
            {@const isCurrent = !frame.isClone && logicalIndex === frame.idx}
            {@const targets = resolveSlideTargets(slide, urls)}
            {@const vars = styleAttr(slideVisualVars(slide, theme))}
            {@const segments = splitHighlight(slide.title)}

            <div
              class={`hero-frame hero-frame--${slide.style}`}
              class:is-active={isCurrent}
              style={vars}
              aria-hidden={!isCurrent ? 'true' : undefined}
              inert={!isCurrent ? true : undefined}
              data-slide-index={frame.idx}
              data-slide-style={slide.style}
            >
              <!-- Escritorio: estilo editorial o texto izquierda + imagen derecha -->
              <div class={`hero-desktop-slide hero-desktop-slide--${slide.style}`}>
                <div class="hero-media">
                  <img
                    src={slide.image.src}
                    alt={slide.style === 'split' ? (slide.image.alt || targets.mobileImageAlt) : ''}
                    width="1200"
                    height="800"
                    draggable="false"
                    fetchpriority={frameIndex === 0 ? 'high' : undefined}
                    loading={frameIndex === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                  />
                </div>
                <div class="hero-content">
                  {#if slide.badge}
                    <span class="hero-eyebrow">{slide.badge}</span>
                  {/if}
                  {#if frameIndex === 0}
                    <h1 class="hero-title">
                      {#each segments as s}
                        {#if s.highlight}<span class="accent-text">{s.text}</span>{:else}{s.text}{/if}
                      {/each}
                    </h1>
                  {:else}
                    <h2 class="hero-title">
                      {#each segments as s}
                        {#if s.highlight}<span class="accent-text">{s.text}</span>{:else}{s.text}{/if}
                      {/each}
                    </h2>
                  {/if}
                  {#if slide.subtitle}
                    <p class="hero-sub">{slide.subtitle}</p>
                  {/if}
                  {#if slide.description}
                    <p class="hero-desc">{slide.description}</p>
                  {/if}
                  {#if targets.primary.visible || targets.secondary.visible}
                    <div class="hero-actions">
                      {#if targets.primary.visible}
                        <a
                          class="btn hero-primary"
                          href={targets.primary.href}
                          draggable="false"
                          target={targets.primary.external ? '_blank' : undefined}
                          rel={targets.primary.external ? 'noopener noreferrer' : undefined}
                          onclick={onSlideLinkClick}
                        >
                          {targets.primary.label}
                        </a>
                      {/if}
                      {#if targets.secondary.visible}
                        <a
                          class="link-arrow hero-secondary"
                          href={targets.secondary.href}
                          draggable="false"
                          target={targets.secondary.external ? '_blank' : undefined}
                          rel={targets.secondary.external ? 'noopener noreferrer' : undefined}
                          onclick={onSlideLinkClick}
                        >
                          {targets.secondary.label}
                          <Icon name="arrow" size={16} />
                        </a>
                      {/if}
                    </div>
                  {/if}
                </div>
              </div>

              <!-- Móvil (< 760px): 1:1 exclusivo con solo imagen como botón completo (sin texto ni botones encima) -->
              <div class="hero-mobile-slide">
                <a
                  class="hero-mobile-hit"
                  href={targets.mobileHref}
                  draggable="false"
                  target={targets.mobileExternal ? '_blank' : undefined}
                  rel={targets.mobileExternal ? 'noopener noreferrer' : undefined}
                  aria-label={targets.mobileAriaLabel}
                  onclick={onSlideLinkClick}
                >
                  <img
                    src={targets.mobileImageSrc}
                    alt={targets.mobileImageAlt}
                    width="800"
                    height="800"
                    draggable="false"
                    fetchpriority={frameIndex === 0 ? 'high' : undefined}
                    loading={frameIndex === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                  />
                </a>
              </div>
            </div>
          {/each}
        </div>

        {#if hasMultiple}
          <button
            type="button"
            class="hero-arrow hero-arrow--prev"
            aria-label="Slide anterior"
            onclick={() => step(-1, true)}
          >
            <Icon name="left" size={20} />
          </button>
          <button
            type="button"
            class="hero-arrow hero-arrow--next"
            aria-label="Siguiente slide"
            onclick={() => step(1, true)}
          >
            <Icon name="right" size={20} />
          </button>
        {/if}
      </div>

      {#if hasMultiple}
        <div class="hero-controls" role="tablist" aria-label="Diapositivas de portada">
          {#each slides as slide, i (slide.id)}
            <button
              type="button"
              class="hero-dot"
              role="tab"
              aria-selected={logicalIndex === i ? 'true' : 'false'}
              aria-current={logicalIndex === i ? 'true' : undefined}
              aria-label={`Ir al slide ${i + 1} de ${slides.length}`}
              onclick={() => goTo(i)}
            ></button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</section>
