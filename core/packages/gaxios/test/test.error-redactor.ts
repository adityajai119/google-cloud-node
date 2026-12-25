// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//    https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import assert from 'assert';
import nock from 'nock';
import {describe, it, afterEach} from 'mocha';
import {GaxiosError, request} from '../src/index.js';
import {defaultErrorRedactor} from '../src/common.js';

const url = 'https://example.com';

const REDACT =
  '<<REDACTED> - See `errorRedactor` option in `gaxios` for configuration>.';

afterEach(() => {
  nock.cleanAll();
});

describe('errorRedactor', () => {
  it('should redact OAuth token params, API key headers and query credentials', async () => {
    nock.disableNetConnect();

    const data = {
      grant_type: 'refresh_token',
      refresh_token: 'dummy-refresh-token',
      client_id: 'dummy-client-id',
      client_secret: 'dummy-client-secret',
      code: 'dummy-auth-code',
      code_verifier: 'dummy-code-verifier',
      subject_token: 'dummy-subject-token',
      scope: 'non-sensitive',
    };
    const body = new URLSearchParams(data);

    const customURL = new URL(url);
    customURL.searchParams.append('key', 'dummy-api-key-query');
    customURL.searchParams.append('access_token', 'dummy-access-token');
    customURL.searchParams.append('token', 'dummy-token');
    customURL.searchParams.append('client_secret', 'dummy-client-secret');
    customURL.searchParams.append('random', 'non-sensitive');

    const scope = nock(url)
      .post('/')
      .query(() => true)
      .reply(400, {error: 'invalid_grant'});

    try {
      await request({
        url: customURL.toString(),
        method: 'POST',
        headers: {
          'X-Goog-Api-Key': 'dummy-api-key',
          Authorization: 'Bearer dummy-auth',
          'X-Goog-User-Project': 'dummy-project',
        },
        data: body,
        retry: false,
      });

      throw new Error('Expected a GaxiosError');
    } catch (e) {
      assert(e instanceof GaxiosError);

      // URLSearchParams body: token params are redacted, others kept
      assert.deepStrictEqual(
        Object.fromEntries(e.config.data as URLSearchParams),
        {
          ...data,
          grant_type: REDACT,
          refresh_token: REDACT,
          client_secret: REDACT,
          code: REDACT,
          code_verifier: REDACT,
          subject_token: REDACT,
        },
      );

      // API key header is redacted
      assert.equal(e.config.headers.get('x-goog-api-key'), REDACT);

      // URL query params are redacted
      const resultURL = new URL(e.config.url);
      assert.equal(resultURL.searchParams.get('key'), REDACT);
      assert.equal(resultURL.searchParams.get('access_token'), REDACT);
      assert.equal(resultURL.searchParams.get('random'), 'non-sensitive');

      // existing redactions still apply
      assert.equal(e.config.headers.get('authorization'), REDACT);
      assert.equal(
        e.config.headers.get('x-goog-user-project'),
        'dummy-project',
      );
      assert.equal(resultURL.searchParams.get('token'), REDACT);
      assert.equal(resultURL.searchParams.get('client_secret'), REDACT);
    } finally {
      scope.done();
    }
  });

  it('should redact token params in string and plain object bodies', () => {
    const {config} = defaultErrorRedactor({
      config: {
        headers: new Headers({'X-Goog-Api-Key': 'dummy-api-key'}),
        url: new URL(
          'https://example.com/token?key=dummy-key&access_token=dummy-access-token&keep=non-sensitive',
        ),
        data: {
          refresh_token: 'dummy-refresh-token',
          code: 'dummy-code',
          code_verifier: 'dummy-code-verifier',
          subject_token: 'dummy-subject-token',
          access_token: 'dummy-access-token',
          keep: 'non-sensitive',
        },
        body: 'refresh_token=dummy&code=dummy&code_verifier=dummy&subject_token=dummy&keep=non-sensitive',
      },
    });

    assert(config);
    assert.equal(config.headers.get('x-goog-api-key'), REDACT);
    assert.equal(config.body, REDACT);
    assert.deepStrictEqual(config.data, {
      refresh_token: REDACT,
      code: REDACT,
      code_verifier: REDACT,
      subject_token: REDACT,
      access_token: REDACT,
      keep: 'non-sensitive',
    });
    assert.equal(config.url.searchParams.get('key'), REDACT);
    assert.equal(config.url.searchParams.get('access_token'), REDACT);
    assert.equal(config.url.searchParams.get('keep'), 'non-sensitive');
  });
});
