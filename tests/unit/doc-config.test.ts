import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOC_BASE_URLS, getDocumentationBaseUrl, getDocumentationUrl } from '../../src/config/doc-config';

test('文档域名：v1/v2/vx 映射正确', () => {
  assert.equal(getDocumentationBaseUrl('v1'), 'https://wot-design-uni.cn/component/');
  assert.equal(getDocumentationBaseUrl('v2'), 'https://v2.wot-ui.cn/component/');
  assert.equal(getDocumentationBaseUrl('vx'), 'https://wot-ui.cn/x/component/');
  assert.equal(DOC_BASE_URLS.vx, 'https://wot-ui.cn/x/component/');
});

test('未知版本回退 v1，URL 拼接正确', () => {
  assert.equal(getDocumentationBaseUrl('v9'), DOC_BASE_URLS.v1);
  assert.equal(getDocumentationUrl('button', 'v2'), 'https://v2.wot-ui.cn/component/button.html');
  assert.equal(getDocumentationUrl('button', 'vx'), 'https://wot-ui.cn/x/component/button.html');
});
