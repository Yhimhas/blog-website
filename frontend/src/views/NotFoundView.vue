<script setup lang="ts">
import SiteIcon from '../components/SiteIcon.vue'
import { RouterLink } from 'vue-router'
</script>
<template>
  <section class="not-found">
    <div class="eyebrow">404 / NOT FOUND</div>
    <h1>没有找到这个页面</h1>
    <p>检查一下地址，或者回到首页继续浏览。</p>
    <RouterLink class="primary-link" to="/">返回首页 <SiteIcon name="arrow" /></RouterLink>
  </section>
</template>
