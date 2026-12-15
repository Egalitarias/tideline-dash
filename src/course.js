// A stage is pure data: add more of these to make more levels.
export const stage1 = {
  name: 'Lantern Reach',
  halfWidth: 16,
  // centre line of the channel as [x, z]
  path: [[0, 0], [0, 80], [30, 150], [30, 220], [-20, 290], [-45, 370], [-10, 440],
    [40, 500], [40, 580], [0, 650], [0, 730]],
  // [x, z, radius]
  rocks: [[-6, 60, 3], [24, 128, 3.5], [38, 190, 3], [12, 262, 4], [-30, 318, 3],
    [-52, 372, 3.5], [-12, 418, 3], [30, 478, 4], [48, 545, 3], [18, 615, 3.5], [-7, 685, 3]],
};
