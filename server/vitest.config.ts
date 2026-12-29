import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // 全部测试共用一个测试库：禁止文件并行，否则互相 TRUNCATE 数据
    fileParallelism: false,
    // Windows 下 PG 冷启动首查询偏慢，默认 5s 会误伤，放宽到 30s
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
