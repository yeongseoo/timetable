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

app.get('/api/timetable', async (req, res) => {
  const schoolCode = parseInt(req.query.school) || 53316;
  const weekNum    = parseInt(req.query.week)   || 0;

  try {
    serverStats.requests++;
    console.log(`[요청] school=${schoolCode} week=${weekNum}`);

    const stText = await getStText();
    console.log('[/st 응답 길이]', stText.length, '앞200자:', stText.slice(0, 200));

    const codes = parseCodes(stText);
    console.log('[파싱된 codes]', codes);

    const param   = Buffer.from(`${codes.code0}_${schoolCode}_0_${weekNum + 1}`).toString('base64');
    const dataUrl = COMCI + codes.comciganCode.slice(0, 7) + param;
    console.log('[데이터 URL]', dataUrl);
    console.log('[param 디코딩]', Buffer.from(param, 'base64').toString());

    const dataResp = await axios.get(dataUrl, {
      headers: { ...HEADERS, 'Referer': COMCI + '/st' },
      responseType: 'arraybuffer',
      timeout: 15000
    });

    const rawText  = dataResp.data.toString('utf-8').replace(/\0/g, '');
    const jsonLine = rawText.split('\n')[0].trim();
    const data     = JSON.parse(jsonLine);

    // 변경 데이터 마크업(">숫자") 처리
    function processData(obj) {
      if (Array.isArray(obj)) {
        return obj.map(item => {
          if (typeof item === 'string' && item.startsWith('>')) {
            return { value: parseInt(item.slice(1)), isChanged: true };
          }
          return processData(item);
        });
      } else if (typeof obj === 'object' && obj !== null) {
        const result = {};
        for (const key in obj) {
          result[key] = processData(obj[key]);
        }
        return result;
      }
      return obj;
    }
    const processedData = processData(data);

    const teacherList = data['자료' + codes.code1];
    teacherList[0] = '';
    const subjectList = data['자료' + codes.code2];
    subjectList[0] = '';

    // currentTT (자료147)에서 마크업(">값") 처리 및 변경 표시
    const currentTT = data['자료' + codes.code4];
    const originalTT = data['자료' + codes.code5];

    function extractWithChanges(value) {
      if (typeof value === 'string' && value.startsWith('>')) {
        return { value: parseInt(value.slice(1)), changed: true };
      }
      return { value: value, changed: false };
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
              // 마크업 처리
              if (typeof period === 'string' && period.startsWith('>')) {
                return parseInt(period.slice(1));
              }
              return period;
            });
          });
        });
      });
    }

    res.json({
      ok: true,
      schoolYear: data['학년도'],
      updateDate: data['자료' + codes.code3],
      teachers:   teacherList,
      subjects:   subjectList,
      currentTT:  markChanges(currentTT, originalTT),
      originalTT: originalTT,
    });

  } catch (e) {
    console.error('[오류]', e.message);
    if (e.response) {
      console.error('[HTTP 상태코드]', e.response.status);
      console.error('[응답 헤더]', e.response.headers);
    }
    res.status(500).json({ ok: false, error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✓ 서버 실행 중: http://localhost:${PORT}`));
