<!--
  Корневой компонент сайта: шапка, область страницы, подвал. Каждый маршрут из
  pages/ рендерится внутри <NuxtPage />. Стили используют только @minicloud/ui-tokens.
-->
<template>
  <div class="layout">
    <header class="layout__header">
      <NuxtLink to="/" class="layout__logo">MiniCloud</NuxtLink>
      <nav class="layout__nav">
        <NuxtLink to="/">Plans</NuxtLink>
        <NuxtLink to="/register">Sign up</NuxtLink>
      </nav>
    </header>
    <main class="layout__main">
      <NuxtPage />
    </main>
    <footer class="layout__footer">
      MiniCloud is an educational project. No real servers were harmed.
    </footer>
  </div>
</template>

<style>
.layout {
  max-width: 1000px;
  margin: 0 auto;
  padding: 0 var(--mc-space-4);
}
.layout__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--mc-space-4) 0;
}
.layout__logo {
  font-size: var(--mc-font-size-lg);
  font-weight: 700;
  color: var(--mc-color-primary);
  text-decoration: none;
}
.layout__nav {
  display: flex;
  gap: var(--mc-space-4);
}
.layout__nav a {
  color: var(--mc-color-text);
}
.layout__main {
  min-height: 60vh;
}
.layout__footer {
  padding: var(--mc-space-8) 0;
  color: var(--mc-color-muted);
  font-size: var(--mc-font-size-sm);
}
</style>
