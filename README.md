# 덕영고 선생님 시간표

컴시간알리미 데이터를 이용한 덕영고등학교 선생님 시간표 조회 웹사이트입니다.

## 실행 방법

### 1. Node.js 설치
https://nodejs.org 에서 LTS 버전 다운로드 후 설치

### 2. 패키지 설치
```
npm install
```

### 3. 서버 실행
```
npm start
```

### 4. 브라우저에서 접속
```
http://localhost:3000
```

## 구조
```
timetable/
├── server.js        ← 백엔드 프록시 서버 (컴시간 API 중계)
├── package.json
└── public/
    └── index.html   ← 프론트엔드 웹페이지
```

## 학교코드
덕영고등학교: **53316**

다른 학교로 바꾸려면 `public/index.html` 첫 줄의 `SCHOOL_CODE`를 변경하세요.
