const express = require('express');
const axios = require('axios');
const iconv = require('iconv-lite');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const COMCI = 'http://comci.net:4082';

// 서버 상태 추적
let serverStats = { requests: 0, lastError: null, uptime: Date.now(), pingHistory: [] };

// 실제 크롬 브라우저와 동일한 헤더
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
  'Accept-Encoding': 'gzip, deflate',
  'Connection': 'keep-alive',
  'Referer': 'http://comci.net:4082/st',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache'
};

async function getStText() {
  const response = await axios.get(COMCI + '/st', {
    headers: HEADERS,
    responseType: 'arraybuffer',
    timeout: 15000,
    maxRedirects: 5
  });
  return iconv.decode(Buffer.from(response.data), 'euc-kr');
}

function parseCodes(text) {
  const comciganCodeMatch = text.match(/\.\/[0-9]+\?[0-9]+l/);
  const code0Match        = text.match(/sc_data\('[0-9]+_/);
  const code1Match        = text.match(/Q성명\(자료\.자료[0-9]+/);
  const code2Match        = text.match(/자료\.자료[0-9]+\[sb\]/);
  const code3Match        = text.match(/=H시간표\.자료[0-9]+/);
  const code4Match        = text.match(/일일자료=Q자료\(자료\.자료[0-9]+/);
  const code5Match        = text.match(/원자료=Q자료\(자료\.자료[0-9]+/);


  if (!comciganCodeMatch) throw new Error('comciganCode 패턴 없음 - /st 응답이 비정상');
  if (!code0Match)        throw new Error('code0 패턴 없음');
  if (!code1Match)        throw new Error('code1 패턴 없음 (한글 인코딩 문제일 수 있음)');
  if (!code2Match)        throw new Error('code2 패턴 없음');
  if (!code3Match)        throw new Error('code3 패턴 없음');
  if (!code4Match)        throw new Error('code4 패턴 없음');
  if (!code5Match)        throw new Error('code5 패턴 없음');

  return {
    comciganCode: comciganCodeMatch[0].slice(1),
    code0: code0Match[0].slice(9, -1),
    code1: code1Match[0].slice(9),
    code2: code2Match[0].slice(5, -4),
    code3: code3Match[0].slice(8),
    code4: code4Match[0].slice(14),
    code5: code5Match[0].slice(13),
  };
}

app.post('/api/ping', (req, res) => {
  const ping = parseInt(req.query.ping) || 0;
  if (ping > 0) {
    serverStats.pingHistory.push(ping);
    if (serverStats.pingHistory.length > 120) {
      serverStats.pingHistory.shift();
    }
  }

  const now = Date.now();
  const uptime = Math.floor((now - serverStats.uptime) / 1000);

  res.json({
    ok: true,
    timestamp: now,
    uptime: uptime,
    requests: serverStats.requests,
    status: 'online',
    version: '1.0',
    pingHistory: serverStats.pingHistory.slice(-60)
  });
});

app.get('/ping', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'ping.html'));
});

async function fetchTimetableData(schoolCode, weekNum) {
  const stText = await getStText();
  const codes = parseCodes(stText);

  const param   = Buffer.from(`${codes.code0}_${schoolCode}_0_${weekNum + 1}`).toString('base64');
  const dataUrl = COMCI + codes.comciganCode.slice(0, 7) + param;

  const dataResp = await axios.get(dataUrl, {
    headers: { ...HEADERS, 'Referer': COMCI + '/st' },
    responseType: 'arraybuffer',
    timeout: 15000
  });

  const rawText  = dataResp.data.toString('utf-8').replace(/\0/g, '');
  const jsonLine = rawText.split('\n')[0].trim();
  const data     = JSON.parse(jsonLine);

  return { data, codes };
}

function markChanges(ttData, originalData) {
  if (!Array.isArray(ttData)) return ttData;

  return ttData.map((grade, gIdx) => {
    if (!Array.isArray(grade)) return grade;

    return grade.map((cls, cIdx) => {
      if (!Array.isArray(cls)) return cls;

      return cls.map((day, dIdx) => {
        if (!Array.isArray(day)) return day;

        return day.map((period, pIdx) => {
          if (typeof period === 'string' && period.startsWith('>')) {
            return parseInt(period.slice(1));
          }
          return period;
        });
      });
    });
  });
}

app.get('/api/timetable', async (req, res) => {
  const schoolCode = parseInt(req.query.school) || 53316;
  const weekNum    = parseInt(req.query.week)   || 0;

  try {
    serverStats.requests++;
    console.log(`[요청] /api/timetable school=${schoolCode} week=${weekNum}`);

    const { data, codes } = await fetchTimetableData(schoolCode, weekNum);

    const teacherList = data['자료' + codes.code1];
    teacherList[0] = '';
    const subjectList = data['자료' + codes.code2];
    subjectList[0] = '';

    const currentTT = data['자료' + codes.code4];
    const originalTT = data['자료' + codes.code5];

    // 구조 확인용 간단 로그
    const checkStructure = (arr, name) => {
      if (!Array.isArray(arr)) {
        console.log(`[${name}] 배열 아님: ${typeof arr}`);
        return;
      }
      console.log(`[${name}] 깊이1=${arr.length}개, [0]타입=${typeof arr[0]}`);
      if (Array.isArray(arr[0])) {
        console.log(`[${name}] 깊이2=[0].length=${arr[0].length}, [0][0]타입=${typeof arr[0][0]}`);
        if (Array.isArray(arr[0][0])) {
          console.log(`[${name}] 깊이3=[0][0].length=${arr[0][0].length}, [0][0][0]타입=${typeof arr[0][0][0]}`);
        }
      }
    };

    checkStructure(currentTT, '원본currentTT');

    const processedTT = markChanges(currentTT, originalTT);
    checkStructure(processedTT, '처리후currentTT');

    res.json({
      ok: true,
      schoolYear: data['학년도'],
      updateDate: data['자료' + codes.code3],
      teachers:   teacherList,
      subjects:   subjectList,
      currentTT:  processedTT,
      originalTT: originalTT,
    });

  } catch (e) {
    console.error('[오류]', e.message);
    if (e.response) {
      console.error('[HTTP 상태코드]', e.response.status);
    }
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/student', async (req, res) => {
  const schoolCode = parseInt(req.query.school) || 53316;
  const weekNum    = parseInt(req.query.week)   || 0;
  const grade      = parseInt(req.query.grade)  || 1;
  const classNum   = parseInt(req.query.class)  || 1;

  try {
    serverStats.requests++;
    console.log(`[요청] /api/student school=${schoolCode} week=${weekNum} grade=${grade} class=${classNum}`);

    const { data, codes } = await fetchTimetableData(schoolCode, weekNum);

    const teacherList = data['자료' + codes.code1];
    teacherList[0] = '';
    const subjectList = data['자료' + codes.code2];
    subjectList[0] = '';

    let currentTT = data['자료' + codes.code4];
    const originalTT = data['자료' + codes.code5];

    // markChanges 먼저 적용 (">값" 마크업 처리)
    currentTT = markChanges(currentTT, originalTT);

    const gIdx = grade;
    const cIdx = classNum;

    if (!Array.isArray(currentTT)) {
      return res.status(400).json({ ok: false, error: 'currentTT가 배열이 아님' });
    }

    if (!currentTT[gIdx] || !currentTT[gIdx][cIdx]) {
      return res.status(400).json({ ok: false, error: `유효하지 않은 학년/반: currentTT[${gIdx}]=${typeof currentTT[gIdx]}` });
    }

    let rawTT = currentTT[gIdx][cIdx];

    // rawTT 구조 분석:
    // - 정상 7개: [요일수=5, 메타, 월, 화, 수, 목, 금]
    // - 월요일 공휴일 6개: [요일수=5, 월데이터, 화, 수, 목, 금]
    // 판단 기준:
    // - rawTT[1].length === 1 && rawTT[1][0] === 0 → 월 생략 (공휴일)
    // - rawTT[1].length > 1 && rawTT.length === 6 → rawTT[1]이 월데이터

    let normalizedTT = [];

    // 월요일 생략 판단
    const isMondayMissing = Array.isArray(rawTT[1]) && rawTT[1].length === 1 && rawTT[1][0] === 0;

    // 월요일이 rawTT[1]에 있는지 판단 (rawTT.length === 6이고 메타가 아닐 때)
    const isMondayInFirst = rawTT.length === 6 && Array.isArray(rawTT[1]) && rawTT[1].length > 1;

    // 케이스 1: 월요일 생략 (공휴일)
    if (isMondayMissing) {
      normalizedTT.push([]);
      // rawTT[2:]를 화~금으로 처리
      for (let i = 2; i < rawTT.length; i++) {
        let dayData = rawTT[i];
        if (Array.isArray(dayData)) {
          if (dayData[0] === 0) {
            normalizedTT.push([]);
          } else {
            normalizedTT.push(dayData.slice(1));
          }
        }
      }
    }
    // 케이스 2: 월요일이 rawTT[1]에 있음 (정상)
    else if (isMondayInFirst) {
      // rawTT[1]을 월요일로 처리
      if (rawTT[1][0] === 0) {
        normalizedTT.push([]);
      } else {
        normalizedTT.push(rawTT[1].slice(1));
      }
      // rawTT[2:]를 화~금으로 처리
      for (let i = 2; i < rawTT.length; i++) {
        let dayData = rawTT[i];
        if (Array.isArray(dayData)) {
          if (dayData[0] === 0) {
            normalizedTT.push([]);
          } else {
            normalizedTT.push(dayData.slice(1));
          }
        }
      }
    }
    // 케이스 3: 정상 (메타가 있고 7개)
    else {
      for (let i = 2; i < rawTT.length; i++) {
        let dayData = rawTT[i];
        if (Array.isArray(dayData)) {
          if (dayData[0] === 0) {
            normalizedTT.push([]);
          } else {
            normalizedTT.push(dayData.slice(1));
          }
        }
      }
    }

    // 금요일이 빠져있으면 추가
    if (normalizedTT.length === 4) {
      normalizedTT.push([]);
    }

    res.json({
      ok: true,
      schoolYear: data['학년도'],
      updateDate: data['자료' + codes.code3],
      teachers:   teacherList,
      subjects:   subjectList,
      grade:      grade,
      classNum:   classNum,
      timetable:  normalizedTT,
    });

  } catch (e) {
    console.error('[오류]', e.message);
    console.error('[스택]', e.stack);
    res.status(500).json({ ok: false, error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✓ 서버 실행 중: http://localhost:${PORT}`));
