const axios = require('axios');
const iconv = require('iconv-lite');

const COMCI = 'http://comci.net:4082';

(async () => {
  const response = await axios.get(COMCI + '/st', {
    responseType: 'arraybuffer',
    timeout: 15000
  });
  
  const text = iconv.decode(response.data, 'euc-kr');
  
  // 자료 번호 찾기
  const dataNumbers = text.match(/자료[0-9]+/g);
  if(dataNumbers) {
    const unique = [...new Set(dataNumbers)].sort();
    console.log('=== 발견된 모든 자료 번호 ===');
    unique.forEach(d => console.log(d));
  }
  
  // URL 패턴 찾기  
  const urls = text.match(/\/\d{5}\?[A-Za-z0-9=&+/%]+/g);
  if(urls) {
    console.log('\n=== 발견된 URL 패턴 ===');
    [...new Set(urls)].slice(0, 5).forEach((u,i) => console.log(`${i+1}. ${u}`));
  }
})();
