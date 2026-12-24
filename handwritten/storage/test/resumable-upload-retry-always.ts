// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import assert from 'assert';
import {describe, it} from 'mocha';
import {
  GaxiosError,
  GaxiosOptions,
  GaxiosOptionsPrepared,
  GaxiosResponse,
} from 'gaxios';
import {
  IdempotencyStrategy,
  RETRYABLE_ERR_FN_DEFAULT,
  RetryOptions,
} from '../src/storage.js';
import {upload} from '../src/resumable-upload.js';

const BUCKET = 'bucket-name';
const FILE = 'file-name';
const RETRY_OPTIONS: RetryOptions = {
  autoRetry: true,
  maxRetries: 3,
  retryDelayMultiplier: 2,
  totalTimeout: 600,
  maxRetryDelay: 0.01,
  retryableErrorFn: RETRYABLE_ERR_FN_DEFAULT,
};

function serviceUnavailable(config: GaxiosOptions): GaxiosError {
  return new GaxiosError(
    'Request failed with status code 503',
    config as GaxiosOptionsPrepared,
    {status: 503} as GaxiosResponse,
  );
}

function createAuthClient(failTimes: number) {
  const requests: GaxiosOptions[] = [];
  return {
    requests,
    async request(opts: GaxiosOptions): Promise<{headers: {location: string}}> {
      requests.push(opts);
      if (requests.length <= failTimes) {
        throw serviceUnavailable(opts);
      }
      return {headers: {location: '/next-uri'}};
    },
  };
}

function makeUpload(
  idempotencyStrategy: IdempotencyStrategy,
  authClient: ReturnType<typeof createAuthClient>,
  params: {ifGenerationMatch?: number} = {},
) {
  return upload({
    bucket: BUCKET,
    file: FILE,
    params,
    retryOptions: {...RETRY_OPTIONS, idempotencyStrategy},
    authClient,
  });
}

describe('resumable-upload idempotency strategy', () => {
  it('should retry the session-start POST after a 503 under RetryAlways', async () => {
    const authClient = createAuthClient(1);
    const up = makeUpload(IdempotencyStrategy.RetryAlways, authClient);

    await up.createURI();

    assert.strictEqual(authClient.requests.length, 2);
    assert.strictEqual(up.uri, '/next-uri');
  });

  it('should not retry the session-start POST under RetryConditional without a precondition', async () => {
    const authClient = createAuthClient(Infinity);
    const up = makeUpload(IdempotencyStrategy.RetryConditional, authClient);

    await assert.rejects(up.createURI(), /503/);
    assert.strictEqual(authClient.requests.length, 1);
  });

  it('should retry the session-start POST under RetryConditional with a precondition', async () => {
    const authClient = createAuthClient(1);
    const up = makeUpload(IdempotencyStrategy.RetryConditional, authClient, {
      ifGenerationMatch: 0,
    });

    await up.createURI();

    assert.strictEqual(authClient.requests.length, 2);
  });
});
