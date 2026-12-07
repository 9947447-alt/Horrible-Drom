# 熄灯之后：反应 / Horrible Dorm: Reaction

> 化学幻想宿舍生存塔防（v6.1.0）。躺平冷凝梦能，搭建反应链阵地击退梦魇。

## 本地运行与检查

```bash
npm start        # 启动本地静态服务（http://127.0.0.1:8787），请勿直接双击 index.html
npm run check:all
npm test
```

## 项目结构

- `index.html` / `styles/`：页面入口与手绘实验手札视觉样式
- `src/content/`：宿舍、炮台、设备、特殊设施、梦魇、反应链与社交数据
- `src/game/`：无 DOM 游戏模拟层
- `src/render/`：Canvas 2D 俯视手绘渲染与小地图
- `src/ui/`：DOM 界面与移动端竖屏兼容面板
- `src/app/` / `src/core/`：控制器、输入管理、WebAudio 与本地存储
- `tests/` / `tools/`：单元/E2E 回归测试、静态门禁与平衡模拟
