const axios = require('axios');
const iconv = require('iconv-lite');

const COMCI = 'http://comci.net:4082';

(async () => {
  const response = await axios.get(COMCI + '/st', {
    responseType: 'arraybuffer',
  });
  
  const text = iconv.decode(response.data, 'euc-kr');
  
  // 1. sc_data 찾기 (학급 정보)
  const scDataMatch = text.match(/sc_data\('([^']+)'/);
  console.log('sc_data:', scDataMatch ? scDataMatch[1] : '없음');
  
  // 2. ba_LoadData 등의 함수 호출 찾기
  const loadCalls = text.match(/ba_LoadData\([^)]*\)|getData\([^)]*\)|load\([^)]*\)/g);
  if(loadCalls) {
    console.log('\n=== LoadData 호출 ===');
    [...new Set(loadCalls)].slice(0, 5).forEach(c => console.log(c));
  }
  
  // 3. 학교 코드, 학급 코드 등 파라미터 찾기
  const schoolMatch = text.match(/\b53316\b/g);
  console.log('\n학교코드 53316 등장 횟수:', schoolMatch ? schoolMatch.length : 0);
  
  // 4. xhr, fetch 호출 찾기
  const xhrCalls = text.match(/open\("GET"[^)]*\)|fetch\([^)]*\)/g);
  if(xhrCalls) {
    console.log('\n=== XHR/Fetch 호출 ===');
    [...new Set(xhrCalls)].slice(0, 3).forEach(c => console.log(c));
  }
  
  // 5. 시간표 렌더링 함수 찾기
  const renderFuncs = text.match(/\w+Disp\s*\(|renderTable\s*\(|showTime\s*\(/g);
  if(renderFuncs) {
    console.log('\n=== 렌더 함수 ===');
    [...new Set(renderFuncs)].forEach(f => console.log(f));
  }
})();
