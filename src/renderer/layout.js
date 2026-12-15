/**
 * 卡片的自动排列
 *
 * 卡片不再固定成“几行几列”，而是依次放进目前最矮的一列：
 * 某个科目内容很多、卡片很高时，后面的卡片会自动补到其他较矮卡片的下方，
 * 不会像表格那样把一整行一起往下顶。
 *
 * - 列数由可用宽度决定（每列不窄于 minColumnWidth）。
 * - 卡片的高度由内容决定。
 * - 如果所有卡片加起来还不到可用高度，就把多出来的高度平均分给各列的卡片，
 *   让各列的底部对齐、填满窗口（单张卡片最高不超过 maxCardHeight）。
 *
 * 内容高度或窗口大小变化时会自动重新排列。
 *
 * measure(item) 返回卡片由内容决定的高度。因为卡片可能被拉伸过，不能直接读它的 offsetHeight，
 * 需要由了解卡片内部结构的调用方来计算。
 */

export function createMasonryLayout({ board, scroller, measure, watch = [], gapX = 20, gapY = 24, minColumnWidth = 290, maxColumns = 6, maxCardHeight = 560 }) {
  const items = Array.from(board.children);
  /** 上一次排列写入每张卡片的尺寸，用来分辨卡片尺寸的变化是不是排列本身造成的 */
  const written = new WeakMap();
  let boardWidth = board.clientWidth;

  function chooseColumns(width) {
    // minColumnWidth 可以是函数：作业字号变化时，每列需要的最小宽度也随之变化
    const minimum = typeof minColumnWidth === 'function' ? minColumnWidth() : minColumnWidth;
    const fit = Math.floor((width + gapX) / (minimum + gapX));
    let columns = Math.max(1, Math.min(maxColumns, items.length, fit));
    // 避免最后只剩一张卡片单独落在下一行（例如 6 张卡片排成 5 + 1）
    if (columns > 1 && items.length % columns === 1) columns -= 1;
    return columns;
  }

  function layout() {
    const width = board.clientWidth;
    if (width <= 0 || items.length === 0) return;
    boardWidth = width;

    const columns = chooseColumns(width);
    const columnWidth = (width - gapX * (columns - 1)) / columns;

    // 1. 读取每张卡片由内容决定的高度
    const naturalHeights = items.map((item) => measure(item));

    // 2. 依次放入目前最矮的一列；高度相同时放在靠左的一列
    const members = Array.from({ length: columns }, () => []);
    const bottoms = new Array(columns).fill(0);
    const columnsOf = new Array(items.length);
    items.forEach((_item, index) => {
      let column = 0;
      for (let candidate = 1; candidate < columns; candidate += 1) {
        if (bottoms[candidate] < bottoms[column]) column = candidate;
      }
      columnsOf[index] = column;
      members[column].push(index);
      bottoms[column] += naturalHeights[index] + gapY;
    });

    // 3. 内容不多时，把多出来的高度平均分给同一列里的卡片
    const heights = naturalHeights.slice();
    const style = getComputedStyle(scroller);
    const available =
      scroller.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom);
    if (available > Math.max(...bottoms) - gapY) {
      for (const indexes of members) {
        const used = indexes.reduce((sum, index) => sum + naturalHeights[index], 0) + gapY * (indexes.length - 1);
        const spare = available - used;
        if (spare <= 0) continue;
        for (const index of indexes) {
          const limit = Math.max(naturalHeights[index], maxCardHeight);
          heights[index] = Math.min(naturalHeights[index] + spare / indexes.length, limit);
        }
      }
    }

    // 4. 写入每张卡片的位置和高度，并让容器的高度与内容一致
    const tops = new Array(columns).fill(0);
    let bottom = 0;
    items.forEach((item, index) => {
      const column = columnsOf[index];
      item.style.width = `${columnWidth}px`;
      item.style.height = `${heights[index]}px`;
      item.style.transform = `translate(${column * (columnWidth + gapX)}px, ${tops[column]}px)`;
      written.set(item, { width: columnWidth, height: heights[index] });
      tops[column] += heights[index] + gapY;
      bottom = Math.max(bottom, tops[column]);
    });
    board.style.height = `${Math.max(0, bottom - gapY)}px`;
  }

  // 内容高度变化（输入、切换编辑 / 预览）或窗口大小变化时重新排列
  const observer = new ResizeObserver((entries) => {
    const changed = entries.some((entry) => {
      if (entry.target === board) {
        // 容器只是因为排列结果而变高或变矮时，不需要再排一次
        return entry.contentRect.width !== boardWidth;
      }
      const size = written.get(entry.target);
      if (!size) return true;
      // 卡片的尺寸如果正是上一次排列写入的值，说明这次变化是排列本身造成的
      const box = entry.borderBoxSize[0] || entry.borderBoxSize;
      return Math.abs(box.inlineSize - size.width) > 0.6 || Math.abs(box.blockSize - size.height) > 0.6;
    });
    if (changed) layout();
  });
  for (const item of items) observer.observe(item);
  for (const element of watch) observer.observe(element);
  observer.observe(board);
  observer.observe(scroller);

  layout();
  return { layout };
}
