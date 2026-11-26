/**
 * 《삼국지: 천하결전》 W2 '남군의 봉화' 백지 전술 지도 벡터 데이터
 * - 인게임 전체 지도(1~1500 마름모)와 300타일 경계를 기준으로 권역, 강줄기, 산맥, 간선 관로 위치를 구성
 * - 타 동맹 점령 색칠/개인 핀이 없는 깨끗한 전략 지도 배경 렌더링에 사용
 */

/**
 * 권역별 백지 전술 구획 (in-game 1~1500 좌표 폴리곤)
 * group: 'north' (북부/손권 방면), 'south' (남부/유비 방면), 'front' (1단계 전장), 'core' (2단계 남군)
 */
export const W2_TERRAIN_ZONES = [
  {
    id: 'nanyang',
    name: '남양',
    group: 'north',
    labelX: 155,
    labelY: 1355,
    points: [
      [1, 1500],
      [320, 1500],
      [320, 1210],
      [1, 1210],
    ],
  },
  {
    id: 'jiangxia',
    name: '강하',
    group: 'north',
    labelX: 255,
    labelY: 1120,
    points: [
      [1, 1210],
      [320, 1210],
      [430, 1140],
      [430, 940],
      [1, 940],
    ],
  },
  {
    id: 'qichun',
    name: '기춘',
    group: 'north',
    labelX: 550,
    labelY: 1320,
    points: [
      [320, 1500],
      [860, 1500],
      [860, 1210],
      [430, 1210],
      [320, 1210],
    ],
  },
  {
    id: 'wuchang',
    name: '무창',
    group: 'north',
    labelX: 590,
    labelY: 1110,
    points: [
      [430, 1210],
      [860, 1210],
      [880, 990],
      [430, 990],
    ],
  },
  {
    id: 'poyang',
    name: '포양',
    group: 'north',
    labelX: 1240,
    labelY: 1340,
    points: [
      [860, 1500],
      [1500, 1500],
      [1500, 1140],
      [1180, 1140],
      [1040, 1240],
      [860, 1240],
    ],
  },
  {
    id: 'yuzhang',
    name: '예장',
    group: 'front',
    labelX: 1010,
    labelY: 1100,
    points: [
      [860, 1240],
      [1040, 1240],
      [1180, 1140],
      [1500, 1140],
      [1500, 900],
      [960, 920],
      [880, 990],
    ],
  },
  {
    id: 'yidu',
    name: '의도',
    group: 'front',
    labelX: 235,
    labelY: 730,
    points: [
      [1, 940],
      [430, 940],
      [440, 580],
      [1, 580],
    ],
  },
  {
    id: 'jianping',
    name: '건평',
    group: 'south',
    labelX: 300,
    labelY: 460,
    points: [
      [1, 580],
      [440, 580],
      [470, 340],
      [270, 310],
      [140, 310],
    ],
  },
  {
    id: 'wuling',
    name: '무릉',
    group: 'south',
    labelX: 150,
    labelY: 165,
    points: [
      [1, 580],
      [140, 310],
      [270, 310],
      [340, 1],
      [1, 1],
    ],
  },
  {
    id: 'lingling',
    name: '영릉',
    group: 'south',
    labelX: 590,
    labelY: 165,
    points: [
      [340, 1],
      [270, 310],
      [470, 340],
      [780, 250],
      [820, 1],
    ],
  },
  {
    id: 'hengyang',
    name: '형양',
    group: 'front',
    labelX: 690,
    labelY: 365,
    points: [
      [470, 340],
      [440, 580],
      [470, 490],
      [920, 480],
      [880, 270],
      [780, 250],
    ],
  },
  {
    id: 'nanjun',
    name: '남군',
    group: 'core',
    labelX: 740,
    labelY: 745,
    points: [
      [430, 990],
      [880, 990],
      [960, 920],
      [950, 480],
      [470, 490],
      [440, 580],
      [430, 940],
    ],
  },
  {
    id: 'changsha-w',
    name: '장사 서쪽',
    group: 'front',
    labelX: 1020,
    labelY: 790,
    points: [
      [960, 920],
      [1210, 920],
      [1180, 590],
      [950, 620],
    ],
  },
  {
    id: 'changsha-e',
    name: '장사 동쪽',
    group: 'front',
    labelX: 1220,
    labelY: 700,
    points: [
      [1210, 920],
      [1500, 900],
      [1500, 510],
      [1180, 590],
    ],
  },
  {
    id: 'xiangdong',
    name: '상동',
    group: 'south',
    labelX: 1110,
    labelY: 430,
    points: [
      [880, 270],
      [920, 480],
      [950, 480],
      [950, 620],
      [1180, 590],
      [1500, 510],
      [1260, 260],
    ],
  },
  {
    id: 'guiyang',
    name: '계양',
    group: 'south',
    labelX: 1340,
    labelY: 150,
    points: [
      [820, 1],
      [780, 250],
      [880, 270],
      [1260, 260],
      [1500, 510],
      [1500, 1],
    ],
  },
];

/**
 * 주요 강줄기 경로 (1~1500 좌표계, SVG 백지 지도용 수계)
 */
export const W2_RIVERS = [
  {
    id: 'yangtze-west-north',
    width: 3.4,
    points: [
      [65, 295],
      [175, 360],
      [270, 470],
      [295, 590],
      [205, 675],
      [125, 760],
      [260, 860],
      [355, 975],
      [425, 1135],
    ],
  },
  {
    id: 'han-north-arc',
    width: 3.2,
    points: [
      [425, 1135],
      [530, 1115],
      [675, 1025],
      [835, 1030],
      [940, 965],
      [1080, 1025],
      [1220, 1135],
      [1395, 1245],
    ],
  },
  {
    id: 'south-river-arc',
    width: 2.8,
    points: [
      [270, 470],
      [410, 465],
      [535, 445],
      [665, 390],
      [815, 375],
      [965, 355],
      [1120, 415],
      [1270, 520],
    ],
  },
  {
    id: 'nanjun-center-stream',
    width: 1.9,
    points: [
      [465, 765],
      [610, 745],
      [745, 710],
      [885, 650],
      [1035, 585],
    ],
  },
  {
    id: 'changsha-branch',
    width: 2.2,
    points: [
      [940, 965],
      [995, 845],
      [1045, 715],
      [1080, 540],
      [1120, 415],
    ],
  },
];

/**
 * 주요 산맥/협곡 지형 띠 (우회가 필요한 대표 산맥 위치 시각 안내)
 */
export const W2_MOUNTAIN_RIDGES = [
  {
    id: 'wuling-ridge',
    points: [
      [60, 70],
      [115, 110],
      [165, 195],
      [95, 250],
    ],
  },
  {
    id: 'yidu-nanjun-ridge',
    points: [
      [395, 585],
      [430, 710],
      [425, 860],
      [460, 965],
    ],
  },
  {
    id: 'nanjun-north-ridge',
    points: [
      [635, 1040],
      [770, 1065],
      [915, 1010],
      [1030, 955],
    ],
  },
  {
    id: 'nanjun-south-ridge',
    points: [
      [465, 455],
      [615, 465],
      [785, 445],
      [925, 495],
    ],
  },
  {
    id: 'yuzhang-poyang-ridge',
    points: [
      [1120, 985],
      [1215, 1075],
      [1315, 1165],
    ],
  },
];

/**
 * 주요 도로/관로 간선 (시각적 지형 참고선)
 */
export const W2_TRUNK_ROADS = [
  [
    [135, 210],
    [255, 390],
    [325, 540],
    [245, 650],
    [310, 880],
    [290, 1140],
    [205, 1340],
  ],
  [
    [325, 540],
    [540, 560],
    [740, 745],
    [910, 910],
    [1080, 1130],
    [1250, 1310],
  ],
  [
    [450, 210],
    [620, 355],
    [740, 745],
    [605, 1085],
    [560, 1310],
  ],
  [
    [740, 745],
    [1010, 795],
    [1190, 690],
    [1140, 440],
    [1300, 195],
  ],
];

/**
 * 스크린샷에서 실제 좌표가 확인된 초기 참고 거점 마커
 * - 사용자가 지도 위에서 성지·관문·요충지·부두/산길을 자유롭게 추가/수정/삭제 가능
 */
export const W2_VERIFIED_MARKERS = [
  {
    id: 'mk-gao-zhi',
    name: '고지',
    type: 'city',
    level: 11,
    presetId: 'city-11',
    region: '의도',
    x: 235,
    y: 582,
    verified: true,
    note: '제보/화면 확인 (11렙 성지 부근)',
  },
  {
    id: 'mk-yidu-keypoint',
    name: '의도 요충지',
    type: 'keypoint',
    level: null,
    presetId: null,
    region: '의도',
    x: 59,
    y: 741,
    verified: true,
    note: '의도 북측 요충지 (화면 경로 목적지 확인)',
  },
  {
    id: 'mk-yidu-xiaqu',
    name: '협구',
    type: 'city',
    level: 13,
    presetId: 'city-13',
    region: '의도',
    x: 254,
    y: 628,
    verified: true,
    note: '의도군 남쪽 협구 (인게임 좌표 확인)',
  },
  {
    id: 'mk-yuzhang-wuping',
    name: '오평',
    type: 'city',
    level: 11,
    presetId: 'city-11',
    region: '예장',
    x: 1472,
    y: 1017,
    verified: true,
    note: '예장-예장군 남쪽-오평 (화면 좌표 확인)',
  },
  {
    id: 'mk-tianling-mountain',
    name: '천릉성(산)',
    type: 'pass',
    level: null,
    presetId: null,
    region: '무릉',
    x: 100,
    y: 100,
    verified: true,
    note: '산 지형 차단 확인 지점',
  },
];
