"""Run against the local test build configured with https://test.invalid."""
from pathlib import Path
import shutil
import json
import base64
from playwright.sync_api import sync_playwright


def exercise(browser, blocked):
    page = browser.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    if blocked:
        page.add_init_script("""
          Object.defineProperty(window, 'sessionStorage', {
            get() { throw new DOMException('Storage denied', 'SecurityError') }
          })
        """)

    def respond(route):
        if route.request.url.endswith('/check_admin_secret'):
            route.fulfill(json=True)
        else:
            route.fulfill(json={"disabled_player_ids": [], "submissions_locked": False,
                                "blog_enabled": True, "stats_page_enabled": True,
                                "youth_u21_enabled": True, "youth_u18_enabled": True})

    page.route("https://test.invalid/**", respond)
    page.goto("http://localhost:5194/?admin=1")
    page.locator("#builder").wait_for()
    unlock = page.get_by_role("button", name="Unlock admin")
    page.get_by_label("Admin secret", exact=True).fill("test-only")
    unlock.click()
    logout = page.get_by_role("button", name="Log out")
    logout.wait_for()
    if not blocked:
        page.goto("http://localhost:5194/admin/reference")
        logout.wait_for()
    logout.click()
    unlock.wait_for()
    assert not logout.is_visible()
    if not blocked:
        assert page.evaluate("Object.keys(sessionStorage).every(k => !k.startsWith('england-wc30-admin-'))")
    page.reload()
    unlock.wait_for()
    assert not errors, errors
    page.close()


def settings_checks(browser):
    page = browser.new_page()
    page.set_default_timeout(7000)
    settings = {"disabled_player_ids": [], "submissions_locked": False,
                "blog_enabled": False, "stats_page_enabled": False,
                "youth_u21_enabled": True, "youth_u18_enabled": True}
    unexpected = []
    failed = False

    def respond(route):
        endpoint = route.request.url.split("/")[-1]
        if endpoint == "get_contest_settings":
            if failed:
                route.fulfill(status=400, json={"message": "offline"})
            else:
                route.fulfill(json=settings)
        elif endpoint == "check_admin_secret":
            route.fulfill(json=True)
        elif endpoint == "set_contest_settings":
            settings["submissions_locked"] = route.request.post_data_json["p_submissions_locked"]
            route.fulfill(json=settings)
        else:
            unexpected.append(endpoint)
            route.fulfill(json=[])

    page.route("https://test.invalid/**", respond)
    for path in ["/blog", "/blog/post", "/stats"]:
        page.goto("http://localhost:5194" + path)
        page.get_by_text("unavailable" if path == "/stats" else "not available").wait_for()
        assert not unexpected, unexpected

    page.goto("http://localhost:5194/admin/settings")
    page.get_by_label("Admin secret", exact=True).fill("test-only")
    page.get_by_role("button", name="Unlock admin").click()
    page.get_by_role("button", name="Lock submissions").click()
    page.get_by_text("Submissions are now locked.").wait_for()
    page.get_by_role("link", name="Squad builder", exact=True).click()
    page.get_by_role("button", name="Submissions closed").wait_for()
    failed = True
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    paused = page.get_by_role("button", name="Posting unavailable")
    paused.wait_for()
    assert paused.is_disabled()
    assert not page.get_by_role("link", name="Most picked").count()
    failed = False
    page.get_by_role("button", name="Retry", exact=True).click()
    page.get_by_role("button", name="Submissions closed").wait_for()
    page.close()
    print("Disabled pages, lock propagation and settings retry passed")


def profile_checks(browser):
    page = browser.new_page()
    page.set_default_timeout(10000)
    page.clock.install()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    pending = []
    retry = False
    user = {"id": "test-profile", "email": "example@test.invalid", "user_metadata": {}}

    def respond(route):
        url = route.request.url
        if "/auth/v1/token" in url:
            if "refresh_token" in url:
                route.abort()
                return
            route.fulfill(json={"user": user, "access_token": "local-test", "refresh_token": "local-only",
                                "token_type": "bearer", "expires_in": 3600})
        elif "/rest/v1/profiles" in url:
            if retry:
                route.fulfill(json=[{**user, "role": "admin"}])
            else:
                pending.append(route)
        elif "/auth/v1/user" in url:
            route.fulfill(json=user)
        else:
            route.fulfill(json={"disabled_player_ids": [], "submissions_locked": False,
                                "blog_enabled": True, "stats_page_enabled": True,
                                "youth_u21_enabled": True, "youth_u18_enabled": True})

    page.route("https://test.invalid/**", respond)
    page.goto("http://localhost:5194/login?redirect=/admin/reference")
    page.locator('input[type=email]').fill(user["email"])
    page.locator('input[type=password]').fill("local-test-only")
    with page.expect_request("**/profiles?*"):
        page.get_by_role("button", name="Log in", exact=True).click()
    page.wait_for_url("**/admin/reference")
    page.get_by_text("Loading…", exact=True).first.wait_for()
    assert not page.get_by_text("Unlock admin").count()
    assert pending
    for route in pending:
        route.fulfill(status=400, json={"message": "Temporary profile failure"})
    retry = True
    page.get_by_role("button", name="Retry profile").click()
    page.get_by_role("heading", name="Reference squad", exact=True).wait_for()
    page.clock.fast_forward(3601000)
    page.get_by_text("Your session expired.", exact=False).wait_for()
    assert not page.get_by_role("heading", name="Reference squad", exact=True).count()
    assert not errors, errors
    page.close()
    print("Delayed profile, retry and session expiry passed")


def statistics_checks(browser):
    page = browser.new_page(viewport={"width": 320, "height": 844})
    page.set_default_timeout(10000)

    def respond(route):
        if route.request.url.endswith("/get_pick_stats"):
            assert route.request.post_data_json["p_include_bots"] is True
            n = 3
            route.fulfill(json={"humanSubmissions": 0, "botSubmissions": 3,
                                "formations": {"4-3-3": n},
                                "players": [{"key": "gk-pickford", "label": None,
                                             "inSquad": n, "inXI": n, "asCaptain": 1}]})
        else:
            route.fulfill(json={"disabled_player_ids": [], "submissions_locked": False,
                                "blog_enabled": True, "stats_page_enabled": True,
                                "youth_u21_enabled": True, "youth_u18_enabled": True})

    page.route("https://test.invalid/**", respond)
    page.goto("http://localhost:5194/stats")
    page.get_by_text("3 squads analysed", exact=True).wait_for()
    page.get_by_text("Jordan Pickford", exact=True).first.wait_for()
    page.get_by_text("33%", exact=True).first.wait_for()
    page.get_by_role("heading", name="Most in squads", exact=True).wait_for()
    assert not page.get_by_label("Include generated squads").count()
    assert "generated" not in page.locator("main").inner_text().lower()
    page.get_by_role("button", name="Refresh", exact=True).click()
    page.get_by_text("3 squads analysed", exact=True).wait_for()
    page.get_by_text("Jordan Pickford", exact=True).first.wait_for()
    page.close()
    print("Leaderboard squad player statistics and public wording passed")


def account_draft_checks(browser):
    context = browser.new_context()
    page = context.new_page()
    page.set_default_timeout(10000)
    user = {"id": "test-saved-account", "email": "fan@test.invalid", "user_metadata": {"display_name": "Test Fan"}}
    saved = None

    def respond(route):
        nonlocal saved
        url = route.request.url
        if "/auth/v1/token" in url:
            route.fulfill(json={"user": user, "access_token": "local-test", "refresh_token": "local-only",
                                "token_type": "bearer", "expires_in": 3600})
        elif "/auth/v1/user" in url:
            route.fulfill(json=user)
        elif "/rest/v1/profiles" in url:
            route.fulfill(json=[{**user, "role": "user", "display_name": "Test Fan"}])
        elif url.endswith("/save_my_squad"):
            saved = route.request.post_data_json["p_squad_param"]
            route.fulfill(json=None)
        elif url.endswith("/get_my_squads"):
            route.fulfill(json={"draft": {"squad_param": saved, "updated_at": "2026-12-14T00:00:00Z"} if saved else None,
                                "predictions": []})
        else:
            route.fulfill(json={"disabled_player_ids": [], "submissions_locked": False,
                                "blog_enabled": True, "stats_page_enabled": True,
                                "youth_u21_enabled": True, "youth_u18_enabled": True})

    context.route("https://test.invalid/**", respond)
    page.goto("http://localhost:5194/login")
    page.get_by_label("Email", exact=True).fill(user["email"])
    page.get_by_label("Password", exact=True).fill("local-test-only")
    page.get_by_role("button", name="Log in", exact=True).click()
    page.get_by_role("link", name="My squads", exact=True).wait_for()
    page.get_by_role("button", name="GK, Pick a player", exact=True).click()
    page.get_by_placeholder("Search by name", exact=False).fill("Pickford")
    page.get_by_role("dialog").get_by_text("Jordan Pickford", exact=True).click()
    page.get_by_role("button", name="Save to account", exact=True).click()
    page.get_by_text("Saved to your account.", exact=False).wait_for()
    assert saved
    page.get_by_role("link", name="My squads", exact=True).click()
    page.get_by_role("button", name="Load account draft", exact=True).wait_for()
    # A second page has no in-memory squad; account load restores through the UI.
    page.reload()
    page.on("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="Load account draft", exact=True).click()
    page.get_by_role("button", name="GK, Jordan Pickford", exact=True).wait_for()
    page.goto("http://localhost:5194/auth/callback?type=recovery")
    page.get_by_role("heading", name="Set new password", exact=True).wait_for()
    context.close()
    print("Account draft save, listing, restore and recovery routing passed")


def bot_preview_checks(browser):
    context = browser.new_context()
    page = context.new_page()
    page.set_default_timeout(10000)
    settings = {"disabled_player_ids": [], "submissions_locked": False,
                "blog_enabled": True, "stats_page_enabled": True,
                "youth_u21_enabled": True, "youth_u18_enabled": True}
    saved = []
    publish_calls = []
    fail_list = True
    fail_publish = True
    fail_save = True
    pending_save = []

    def respond(route):
        nonlocal fail_publish, fail_save
        endpoint = route.request.url.split('/')[-1].split('?')[0]
        if endpoint == 'get_contest_settings':
            route.fulfill(json=settings)
        elif endpoint == 'check_admin_secret':
            route.fulfill(json=True)
        elif endpoint == 'squad_predictions':
            if fail_list:
                route.fulfill(status=400, json={"message": "Example list offline"})
            else:
                route.fulfill(json=saved)
        elif endpoint == 'publish_qa_bot_batch':
            payload = route.request.post_data_json
            publish_calls.append(payload)
            if fail_publish:
                fail_publish = False
                route.fulfill(status=503, json={"message": "Publishing interrupted"})
            else:
                saved[:] = [{"id": str(i), "squad_param": bot['squad_param'], "bot_name": bot['bot_name'],
                             "is_bot": True, "view_count": 0, "created_at": "2026-12-21T00:00:00Z"}
                            for i, bot in enumerate(payload['p_bots'])]
                route.fulfill(json={"created": len(saved), "errors": [], "outcomes":
                                    [{"index": i, "status": "created", "id": str(i)} for i in range(len(saved))]})
        elif endpoint == 'update_qa_bot':
            if fail_save:
                fail_save = False
                route.fulfill(status=503, json={"message": "Save interrupted"})
            else:
                pending_save.append(route)
        elif endpoint == 'reference_squad':
            route.fulfill(json=[])
        else:
            route.fulfill(json=[])

    page.route('https://test.invalid/**', respond)
    page.goto('http://localhost:5194/admin/bots')
    page.get_by_label('Admin secret', exact=True).fill('test-only')
    page.get_by_role('button', name='Unlock admin', exact=True).click()
    page.get_by_text('Could not load examples:', exact=False).wait_for()
    assert not page.get_by_text('No bots yet.', exact=False).count()
    fail_list = False
    page.get_by_role('button', name='Retry loading examples').click()
    page.get_by_text('No bots yet.', exact=False).wait_for()
    page.get_by_label('Count', exact=True).fill('3')
    page.get_by_role('button', name='Generate preview', exact=True).click()
    preview = page.get_by_role('region', name='Example preview')
    preview.get_by_text('Preview: 3 examples', exact=True).wait_for()
    assert not publish_calls
    assert preview.locator('details').count() == 3
    summaries = preview.locator('summary').all_text_contents()
    assert all(any(style in text for text in summaries) for style in ['Balanced', 'Youth-focused', 'Experienced'])
    preview.locator('summary').first.click()
    preview.get_by_text('Bench:', exact=False).first.wait_for()
    preview.get_by_role('button', name='Publish preview', exact=True).click()
    page.get_by_text('Publishing interrupted', exact=False).wait_for()
    preview.get_by_role('button', name='Publish preview', exact=True).click()
    page.get_by_text('Created 3 of 3 examples.', exact=True).wait_for()
    assert publish_calls[0] == publish_calls[1]
    assert preview.get_by_role('button', name='Publishing confirmed').is_disabled()
    names = [bot['bot_name'] for bot in saved]
    page.get_by_role('button', name=names[0], exact=False).click()
    name = page.get_by_role('textbox', name='Display name')
    name.fill('Unsaved example name')
    page.once('dialog', lambda dialog: dialog.dismiss())
    page.get_by_role('button', name=names[1], exact=False).click()
    assert name.input_value() == 'Unsaved example name'
    page.get_by_role('button', name='Save changes', exact=True).click()
    page.get_by_text('Save interrupted', exact=True).wait_for()
    assert page.get_by_role('button', name='Save changes', exact=True).is_enabled()
    page.get_by_role('button', name='Save changes', exact=True).click()
    page.wait_for_timeout(100)
    assert pending_save
    assert page.get_by_role('button', name='Delete all bots', exact=True).is_disabled()
    pending_save.pop().fulfill(json=True)
    page.get_by_text('Bot squad saved.', exact=True).wait_for()
    context.close()
    print('Bot preview, publish retry, load/save failures and unsaved-edit protection passed')


def leaderboard_checks(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844})
    page = context.new_page()
    page.set_default_timeout(10000)
    settings = {"disabled_player_ids": [], "submissions_locked": False,
                "blog_enabled": True, "stats_page_enabled": True,
                "youth_u21_enabled": True, "youth_u18_enabled": True}
    directory = Path('supabase/seeds/lionxi-examples-v1')
    manifest = json.loads((directory / 'manifest.json').read_text())
    bots = [bot for batch in manifest['batches'] for bot in json.loads((directory / batch['file']).read_text())]
    bots += json.loads(Path('supabase/seeds/lionxi-personas-v2/batch-1.json').read_text())
    rows = [{**bot, "created_at": "2026-12-21T00:00:00Z", "submitter_name": None,
             "rank": None, "total": None, "id": str(i), "example_order": i + 1,
             "formation": json.loads(base64.b64decode(bot['squad_param']))['f']} for i, bot in enumerate(bots)]
    fail_more = True
    hold_formation = False
    benchmark = False
    reset_more = False
    pending = []

    def result(payload):
        filtered = [row for row in rows if (not payload['p_style'] or row['bot_style'] == payload['p_style'])
                    and (not payload['p_formation'] or row['formation'] == payload['p_formation'])]
        remaining = [row for row in filtered if row['example_order'] > (int(payload['p_after']['id']) + 1 if payload['p_after'] else 0)]
        entries = [dict(row) for row in remaining[:20]]
        ref = json.loads(base64.b64decode(bots[0]['squad_param']))
        ref_xi = set(ref['xi'].values())
        ref_bench = set(ref['s']) - ref_xi
        if benchmark:
            for entry in entries:
                state = json.loads(base64.b64decode(entry['squad_param']))
                xi = set(state['xi'].values())
                entry['total'] = 10 * len(xi & ref_xi) + 5 * len((set(state['s']) - xi) & ref_bench) + (30 if state['c'] == ref['c'] else 0)
                entry['rank'] = int(entry['id']) + 1
        return {"entries": entries, "total": len(filtered), "snapshot": 173,
                "reference": {"id": 1, "squad_param": bots[0]['squad_param'], "label": "Test benchmark", "updated_at": "2026-12-21T00:00:00Z"} if benchmark else None,
                "referenceVersion": "benchmark" if benchmark else "none",
                "nextCursor": {"id": entries[-1]["id"], "createdAt": entries[-1]["created_at"], "score": entries[-1]['total']} if len(remaining) > 20 else None}

    def respond(route):
        nonlocal fail_more, reset_more
        endpoint = route.request.url.split('/')[-1].split('?')[0]
        if endpoint == 'get_contest_settings':
            route.fulfill(json=settings)
        elif endpoint == 'get_leaderboard_page':
            payload = route.request.post_data_json
            assert payload['p_style'] is None
            if payload['p_after'] and reset_more:
                reset_more = False
                route.fulfill(json={"reset": True})
            elif payload['p_after'] and fail_more:
                fail_more = False
                route.fulfill(status=503, json={"message": "Load more unavailable"})
            elif hold_formation and payload['p_formation'] == '4-3-3':
                pending.append((route, result(payload)))
            else:
                route.fulfill(json=result(payload))
        else:
            route.fulfill(json=[])

    page.route('https://test.invalid/**', respond)
    page.goto('http://localhost:5194/examples?style=youth')
    page.get_by_text('Showing 20 of 173 matching squads', exact=True).wait_for()
    cards = page.locator('[data-prediction-id]')
    assert cards.count() == 20
    assert not page.get_by_role('link', name='Examples', exact=True).count()
    assert '/leaderboard' in page.url
    assert not page.get_by_text('pts', exact=False).count()
    page.get_by_role('button', name='Load more', exact=True).click()
    page.get_by_text('Could not load more squads.', exact=False).wait_for()
    assert cards.count() == 20
    page.get_by_role('button', name='Retry leaderboard', exact=True).click()
    page.get_by_text('Showing 40 of 173 matching squads', exact=True).wait_for()
    for expected in [60,80,100,120,140,160,173]:
        page.get_by_role('button', name='Load more', exact=True).click()
        page.get_by_text(f'Showing {expected} of 173 matching squads', exact=True).wait_for()
    assert not page.get_by_role('button', name='Load more', exact=True).count()
    assert len(set(cards.evaluate_all('(nodes) => nodes.map(n => n.dataset.predictionId)'))) == 173
    assert page.get_by_text('United Kingdom', exact=True).count() == 156
    assert page.get_by_text('Bulgaria', exact=True).count() == 6
    assert page.get_by_text('Generated example', exact=True).count() == 0
    assert page.get_by_text('Generated squad', exact=True).count() == 0
    assert not page.get_by_label('Selection style', exact=True).count()
    assert not any(label in page.locator('main').inner_text() for label in ['Balanced', 'Youth-focused', 'Experienced'])
    formation = page.get_by_label('Formation', exact=True)
    formation.select_option('4-3-3')
    expected = len([row for row in rows if row['formation'] == '4-3-3'])
    page.get_by_text(f'Showing {min(20, expected)} of {expected} matching squads', exact=True).wait_for()
    assert cards.count() == min(20, expected)
    assert all('4-3-3' in text for text in cards.all_text_contents())
    assert 'style=' not in page.url
    formation.select_option('')
    page.get_by_text('Showing 20 of 173 matching squads', exact=True).wait_for()
    hold_formation = True
    formation.select_option('4-3-3')
    page.get_by_text('Loading leaderboard…', exact=True).wait_for()
    formation.select_option('4-2-3-1')
    expected = len([row for row in rows if row['formation'] == '4-2-3-1'])
    page.get_by_text(f'Showing {min(20, expected)} of {expected} matching squads', exact=True).wait_for()
    assert pending
    for route, data in pending:
        route.fulfill(json=data)
    page.wait_for_timeout(100)
    assert all('4-2-3-1' in text for text in cards.all_text_contents())
    hold_formation = False
    formation.select_option('')
    page.get_by_text('Showing 20 of 173 matching squads', exact=True).wait_for()
    benchmark = True
    reset_more = True
    page.get_by_role('button', name='Load more', exact=True).click()
    page.get_by_text('215 pts', exact=True).wait_for()
    assert cards.count() == 20
    assert page.get_by_label('Overall rank 1', exact=True).is_visible()
    page.get_by_role('button', name='Load more', exact=True).click()
    page.get_by_text('Showing 40 of 173 matching squads', exact=True).wait_for()
    assert page.get_by_label('Overall rank 40', exact=True).is_visible()
    for width in [390,320]:
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), page.evaluate('Array.from(document.querySelectorAll("main *")).filter(e => e.getBoundingClientRect().right > window.innerWidth).map(e => ({tag:e.tagName, text:e.textContent.slice(0,100), width:e.getBoundingClientRect().width}))')
    cards.first.get_by_role('link').click()
    page.get_by_role('button', name='Copy share link', exact=True).wait_for()
    assert page.get_by_role('button', name='Copy share link', exact=True).is_enabled()
    context.close()
    print('Leaderboard redirect, pagination, filters, flags, stale responses, retry and mobile layout passed')


with sync_playwright() as pw:
    path = None if Path(pw.chromium.executable_path).exists() else shutil.which("chromium")
    browser = pw.chromium.launch(executable_path=path)
    for blocked in (False, True):
        exercise(browser, blocked)
        print("Admin logout passed with session storage", "blocked" if blocked else "available")
    settings_checks(browser)
    profile_checks(browser)
    statistics_checks(browser)
    account_draft_checks(browser)
    bot_preview_checks(browser)
    leaderboard_checks(browser)
    browser.close()
    webkit = pw.webkit.launch()
    leaderboard_checks(webkit)
    webkit.close()
