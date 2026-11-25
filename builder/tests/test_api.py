import pytest


def test_daily_asof_and_adjustment(client):
    payload = client.get('/api/daily/600519.SH?asof=2024-01-02&n=3').json()
    assert all(row['date'] <= '2024-01-02' for row in payload['bars'])
    assert payload['bars'][-2]['close'] == 5.
    assert payload['bars'][-2]['limit_up'] == 5.5
    assert payload['bars'][-1]['close'] == 10.
    earlier = client.get('/api/daily/600519.SH?asof=2024-01-01&n=1').json()
    assert earlier['bars'][0]['close'] == 10.
    raw = client.get('/api/daily/600519.SH?asof=2024-01-02&n=3&adj=none').json()
    assert raw['bars'][-2]['close'] == 10.


def test_minute_241(client):
    response = client.get('/api/minute/600519.SH/2024-01-02')
    assert response.status_code == 200
    assert len(response.json()['bars']) == 241
    assert response.json()['bars'][0]['time'] == '09:30'
    assert response.json()['bars'][-1]['time'] == '15:00'


@pytest.mark.parametrize('path', ['/api/daily/000000.SH?asof=2024-01-02',
                                  '/api/daily/600519.SH?asof=1990-01-01',
                                  '/api/minute/600519.SH/2024-01-03', '/api/ladder/1990-01-01',
                                  '/api/journal/123/outcome'])
def test_missing_chinese(client, path):
    response = client.get(path)
    assert response.status_code == 404
    assert 'message' in response.json()


def test_ranges_ladder_sentiment(client):
    assert client.get('/api/meta').json()['minute_range'] == ['2024-01-02', '2024-01-02']
    assert client.get('/api/days?start=2024-01-01&end=2024-01-02').json() == ['2024-01-01', '2024-01-02']
    assert isinstance(client.get('/api/sentiment?start=2024-01-01&end=2024-01-02').json()[0]['board_ladder'], dict)
    assert client.get('/api/ladder/2024-01-02').status_code == 200


def test_quiz_lengths_and_pool(client):
    quiz = client.get('/api/quiz/random?mode=daily&pool=board2plus').json()
    assert quiz['mode'] == 'daily'
    assert '2023-09-29' <= quiz['date'] <= '2024-01-06'
    assert client.get('/api/quiz/random?mode=daily&start=2023-06-01&end=2023-06-02').status_code == 404
    minute = client.get('/api/quiz/random?mode=minute').json()
    assert minute['date'] == '2024-01-02'


@pytest.mark.parametrize('mode,action,correct', [('daily','buy',True), ('daily','flat',False),
                                               ('minute','buy',False), ('minute','sell',True)])
def test_journal_server_outcome(client, mode, action, correct):
    entry = {'quiz_id': 'test', 'mode': mode, 'code': '600519.SH', 'date': '2024-01-02',
             'step_date': '2024-01-02', 'step_time': '09:30' if mode == 'minute' else None,
             'action': action, 'confidence': 4, 'note': '测试', 'sentiment_snapshot': {'broken_rate': .99}}
    response = client.post('/api/journal', json=entry)
    assert response.status_code == 200, response.text
    outcome = client.get(f"/api/journal/{response.json()['id']}/outcome").json()
    assert outcome['correct'] is correct
    assert outcome['next_close_ret'] == pytest.approx(20.)
    if mode == 'minute':
        assert outcome['execution_time'] == '09:31'
        assert outcome['next_open_ret'] == 0.
    journal = client.get('/api/journal').json()
    assert journal[0]['sentiment_snapshot']['broken_rate'] == .1
    expected_date = '2024-01-01' if mode == 'minute' else '2024-01-02'
    assert journal[0]['sentiment_snapshot']['date'] == expected_date
    stats = client.get('/api/journal/stats').json()
    assert stats['total']['count'] == 1
    assert stats['total']['accuracy'] == int(correct)
    assert stats['by_mode'][mode]['count'] == 1


def test_last_minute_unavailable_and_validation(client):
    entry = {'quiz_id': 'test', 'mode': 'minute', 'code': '600519.SH', 'date': '2024-01-02',
             'step_date': '2024-01-02', 'step_time': '15:00', 'action': 'buy', 'confidence': 1, 'note': ''}
    identifier = client.post('/api/journal', json=entry).json()['id']
    assert not client.get(f'/api/journal/{identifier}/outcome').json()['available']
    entry['step_time'] = '12:30'
    assert client.post('/api/journal', json=entry).status_code == 404
    entry['confidence'] = 6
    assert client.post('/api/journal', json=entry).status_code == 422


def test_minute_lunch_uses_next_trading_minute(client):
    entry = {'quiz_id': 'test', 'mode': 'minute', 'code': '600519.SH', 'date': '2024-01-02',
             'step_date': '2024-01-02', 'step_time': '11:30', 'action': 'buy', 'confidence': 1}
    identifier = client.post('/api/journal', json=entry).json()['id']
    outcome = client.get(f'/api/journal/{identifier}/outcome').json()
    assert outcome['execution_time'] == '13:01'


def test_missing_next_minute_not_filled(client, monkeypatch):
    repository = client.app.state.repository
    original = repository.minute
    monkeypatch.setattr(repository, 'minute', lambda code, day: [
        row for row in original(code, day) if row['time'] != '09:31'])
    entry = {'quiz_id': 'test', 'mode': 'minute', 'code': '600519.SH', 'date': '2024-01-02',
             'step_date': '2024-01-02', 'step_time': '09:30', 'action': 'buy', 'confidence': 1}
    identifier = client.post('/api/journal', json=entry).json()['id']
    assert not client.get(f'/api/journal/{identifier}/outcome').json()['available']


def test_missing_next_day_excluded_from_stats(client):
    last = client.get('/api/meta').json()['daily_range'][1]
    entry = {'quiz_id': 'test', 'mode': 'daily', 'code': '600519.SH', 'date': last,
             'step_date': last, 'action': 'buy', 'confidence': 1}
    identifier = client.post('/api/journal', json=entry).json()['id']
    assert not client.get(f'/api/journal/{identifier}/outcome').json()['available']
    assert client.get('/api/journal/stats').json()['total']['accuracy'] is None
