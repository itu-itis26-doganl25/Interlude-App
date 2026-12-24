"""
API tests for following (WBS-4.3): follow and unfollow, followers and following
lists, friends (mutual follows) and the follow fields on a profile.
"""

import pytest
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from rest_framework import status

from apps.accounts.models import User

pytestmark = pytest.mark.django_db

FRIENDS = "/api/me/friends/"
PERSON_KEYS = {"id", "username", "display_name", "avatar_url", "role", "is_following"}


def follow_url(user):
    return reverse("profiles:follow", args=[user.pk])


def followers_url(user):
    return reverse("profiles:followers", args=[user.pk])


def following_url(user):
    return reverse("profiles:following", args=[user.pk])


def profile_url(user):
    return reverse("profiles:detail", args=[user.pk])


def usernames(response):
    return [item["username"] for item in response.data["results"]]


def make_listeners(count, prefix="fan"):
    return [
        User.objects.create_user(username=f"{prefix}{i:02}", email=f"{prefix}{i}@example.com")
        for i in range(count)
    ]


def count_queries(call):
    with CaptureQueriesContext(connection) as queries:
        call()
    return len(queries)


# --- follow and unfollow ---


@pytest.mark.parametrize("method", ["post", "delete"])
def test_follow_and_unfollow_require_login(api_client, musician, method):
    response = getattr(api_client, method)(follow_url(musician))

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.parametrize("target", ["followers", "following"])
def test_lists_require_login(api_client, listener, target):
    url = followers_url(listener) if target == "followers" else following_url(listener)

    assert api_client.get(url).status_code == status.HTTP_401_UNAUTHORIZED


def test_friends_require_login(api_client):
    assert api_client.get(FRIENDS).status_code == status.HTTP_401_UNAUTHORIZED


def test_follow_returns_state_and_count(api_client, listener, musician):
    api_client.force_authenticate(listener)

    response = api_client.post(follow_url(musician))

    assert response.status_code == status.HTTP_200_OK
    assert response.data == {"is_following": True, "follower_count": 1}


def test_following_twice_is_idempotent(api_client, listener, musician):
    from apps.profiles.models import Follow

    api_client.force_authenticate(listener)

    api_client.post(follow_url(musician))
    response = api_client.post(follow_url(musician))

    assert response.status_code == status.HTTP_200_OK
    assert response.data == {"is_following": True, "follower_count": 1}
    assert Follow.objects.count() == 1


def test_unfollow_returns_state_and_count(api_client, listener, other_listener, musician, follow):
    follow(listener, musician)
    follow(other_listener, musician)
    api_client.force_authenticate(listener)

    response = api_client.delete(follow_url(musician))

    assert response.status_code == status.HTTP_200_OK
    assert response.data == {"is_following": False, "follower_count": 1}


def test_unfollowing_someone_you_do_not_follow_is_fine(api_client, listener, musician):
    api_client.force_authenticate(listener)

    response = api_client.delete(follow_url(musician))

    assert response.status_code == status.HTTP_200_OK
    assert response.data == {"is_following": False, "follower_count": 0}


@pytest.mark.parametrize("method", ["post", "delete"])
def test_cannot_follow_yourself(api_client, listener, method):
    from apps.profiles.models import Follow

    api_client.force_authenticate(listener)

    response = getattr(api_client, method)(follow_url(listener))

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "cannot_follow_self"
    assert Follow.objects.count() == 0


@pytest.mark.parametrize("method", ["post", "delete"])
def test_unknown_or_deactivated_user_is_not_found(api_client, listener, musician, method):
    musician.is_active = False
    musician.save()
    api_client.force_authenticate(listener)
    call = getattr(api_client, method)

    assert call(follow_url(musician)).status_code == status.HTTP_404_NOT_FOUND
    assert call("/api/profiles/999999/follow/").status_code == status.HTTP_404_NOT_FOUND


def test_listeners_can_follow_listeners_and_musicians_can_follow_anyone(
    api_client, listener, other_listener, musician
):
    api_client.force_authenticate(listener)
    assert api_client.post(follow_url(other_listener)).data["is_following"] is True

    api_client.force_authenticate(musician)
    assert api_client.post(follow_url(listener)).data["is_following"] is True


def test_the_database_rejects_duplicates_and_self_follows(listener, musician, follow):
    from apps.profiles.models import Follow

    follow(listener, musician)

    with pytest.raises(IntegrityError), transaction.atomic():
        Follow.objects.create(follower=listener, followee=musician)
    with pytest.raises(IntegrityError), transaction.atomic():
        Follow.objects.create(follower=listener, followee=listener)


def test_deleting_a_user_deletes_their_follows(listener, other_listener, musician, follow):
    from apps.profiles.models import Follow

    follow(listener, musician)
    follow(musician, listener)
    follow(other_listener, musician)

    listener.delete()

    assert [(f.follower, f.followee) for f in Follow.objects.all()] == [(other_listener, musician)]


# --- followers and following lists ---


def test_followers_list_newest_first(
    api_client, listener, other_listener, third_listener, musician, follow
):
    follow(listener, musician)
    follow(other_listener, musician)
    follow(third_listener, musician)
    api_client.force_authenticate(listener)

    response = api_client.get(followers_url(musician))

    assert response.status_code == status.HTTP_200_OK
    assert usernames(response) == ["listener3", "listener2", "listener1"]


def test_following_list_newest_first(api_client, listener, musician, other_musician, follow):
    follow(listener, musician)
    follow(listener, other_musician)
    api_client.force_authenticate(listener)

    response = api_client.get(following_url(listener))

    assert usernames(response) == ["artist2", "artist1"]


def test_list_items_are_public_person_cards(api_client, listener, musician, follow):
    follow(listener, musician)
    api_client.force_authenticate(listener)

    item = api_client.get(following_url(listener)).data["results"][0]

    assert set(item) == PERSON_KEYS
    assert item["role"] == "musician"
    assert "email" not in item


def test_is_following_is_relative_to_the_caller(
    api_client, listener, other_listener, musician, other_musician, follow
):
    follow(other_listener, musician)
    follow(other_listener, other_musician)
    follow(listener, musician)  # the caller follows only one of the two
    api_client.force_authenticate(listener)

    items = {
        item["username"]: item["is_following"]
        for item in api_client.get(following_url(other_listener)).data["results"]
    }

    assert items == {"artist1": True, "artist2": False}


def test_the_caller_in_a_list_is_not_following_themselves(
    api_client, listener, musician, follow
):
    follow(listener, musician)
    api_client.force_authenticate(listener)

    items = api_client.get(followers_url(musician)).data["results"]

    assert [(i["username"], i["is_following"]) for i in items] == [("listener1", False)]


def test_lists_are_paginated(api_client, listener, musician, follow):
    for fan in make_listeners(25):
        follow(fan, musician)
    api_client.force_authenticate(listener)

    first = api_client.get(followers_url(musician))
    second = api_client.get(followers_url(musician), {"page": 2})
    small = api_client.get(followers_url(musician), {"page_size": 3})

    assert set(first.data) == {"count", "next", "previous", "results"}
    assert first.data["count"] == 25
    assert len(first.data["results"]) == 20
    assert first.data["next"] is not None and first.data["previous"] is None
    assert len(second.data["results"]) == 5 and second.data["next"] is None
    assert len(small.data["results"]) == 3


def test_deactivated_accounts_are_left_out_of_lists(
    api_client, listener, other_listener, musician, follow
):
    follow(listener, musician)
    follow(other_listener, musician)
    other_listener.is_active = False
    other_listener.save()
    api_client.force_authenticate(listener)

    response = api_client.get(followers_url(musician))

    assert usernames(response) == ["listener1"]
    assert response.data["count"] == 1


def test_lists_of_unknown_or_deactivated_users_are_not_found(api_client, listener, musician):
    musician.is_active = False
    musician.save()
    api_client.force_authenticate(listener)

    assert api_client.get(followers_url(musician)).status_code == status.HTTP_404_NOT_FOUND
    assert api_client.get(following_url(musician)).status_code == status.HTTP_404_NOT_FOUND
    assert api_client.get("/api/profiles/999999/followers/").status_code == 404


def test_lists_use_a_fixed_number_of_queries(api_client, listener, musician, follow):
    api_client.force_authenticate(listener)
    fans = make_listeners(12)
    follow(fans[0], musician)
    few = count_queries(lambda: api_client.get(followers_url(musician)))

    for fan in fans[1:]:
        follow(fan, musician)
        follow(listener, fan)
    many = count_queries(lambda: api_client.get(followers_url(musician)))

    assert many == few


# --- friends (mutual follows) ---


def test_friends_are_mutual_follows_only(
    api_client, listener, other_listener, third_listener, musician, follow
):
    follow(listener, other_listener)
    follow(other_listener, listener)  # mutual: a friend
    follow(listener, musician)  # one-sided, I follow them
    follow(third_listener, listener)  # one-sided, they follow me
    api_client.force_authenticate(listener)

    response = api_client.get(FRIENDS)

    assert response.status_code == status.HTTP_200_OK
    assert usernames(response) == ["listener2"]
    assert response.data["count"] == 1


def test_a_friend_item_is_a_person_card_without_activity(
    api_client, listener, other_listener, follow
):
    follow(listener, other_listener)
    follow(other_listener, listener)
    api_client.force_authenticate(listener)

    item = api_client.get(FRIENDS).data["results"][0]

    assert set(item) == PERSON_KEYS | {"now_playing"}
    assert item["is_following"] is True
    assert item["now_playing"] is None


def test_friends_are_paginated_and_skip_deactivated_accounts(api_client, listener, follow):
    fans = make_listeners(22)
    for fan in fans:
        follow(listener, fan)
        follow(fan, listener)
    fans[0].is_active = False
    fans[0].save()
    api_client.force_authenticate(listener)

    first = api_client.get(FRIENDS)

    assert set(first.data) == {"count", "next", "previous", "results"}
    assert first.data["count"] == 21
    assert len(first.data["results"]) == 20
    assert "fan00" not in usernames(first)


def test_friends_use_a_fixed_number_of_queries(api_client, listener, follow):
    api_client.force_authenticate(listener)
    fans = make_listeners(12)
    follow(listener, fans[0])
    follow(fans[0], listener)
    few = count_queries(lambda: api_client.get(FRIENDS))

    for fan in fans[1:]:
        follow(listener, fan)
        follow(fan, listener)
    many = count_queries(lambda: api_client.get(FRIENDS))

    assert many == few


# --- follow fields on a profile ---


def test_profile_has_follow_counts_and_state(
    api_client, listener, other_listener, musician, follow
):
    follow(listener, musician)
    follow(other_listener, musician)
    follow(musician, listener)
    api_client.force_authenticate(listener)

    data = api_client.get(profile_url(musician)).data

    assert data["follower_count"] == 2
    assert data["following_count"] == 1
    assert data["is_following"] is True


def test_is_following_is_false_when_not_following_and_on_your_own_profile(
    api_client, listener, musician
):
    api_client.force_authenticate(listener)

    assert api_client.get(profile_url(musician)).data["is_following"] is False
    own = api_client.get(reverse("profiles:me")).data
    assert own["is_following"] is False
    assert own["follower_count"] == own["following_count"] == 0


def test_counts_leave_out_deactivated_accounts(
    api_client, listener, other_listener, musician, follow
):
    follow(listener, musician)
    follow(other_listener, musician)
    other_listener.is_active = False
    other_listener.save()
    api_client.force_authenticate(listener)

    assert api_client.get(profile_url(musician)).data["follower_count"] == 1


def test_listener_profile_lists_followed_musicians_only(
    api_client, listener, other_listener, musician, other_musician, follow
):
    follow(listener, musician)
    follow(listener, other_listener)  # a listener is not an "artist"
    follow(listener, other_musician)
    api_client.force_authenticate(other_listener)

    data = api_client.get(profile_url(listener)).data

    assert [a["username"] for a in data["followed_artists"]] == ["artist2", "artist1"]
    assert set(data["followed_artists"][0]) == PERSON_KEYS


def test_followed_artists_show_at_most_ten(api_client, listener, follow):
    for i in range(12):
        artist = User.objects.create_user(
            username=f"band{i:02}", email=f"band{i}@example.com", role=User.Role.MUSICIAN
        )
        follow(listener, artist)
    api_client.force_authenticate(listener)

    data = api_client.get(reverse("profiles:me")).data

    assert len(data["followed_artists"]) == 10
    assert data["followed_artists"][0]["username"] == "band11"  # the newest follow


def test_musician_profile_has_no_followed_artists(api_client, listener, musician):
    api_client.force_authenticate(listener)

    assert "followed_artists" not in api_client.get(profile_url(musician)).data


def test_profile_user_card_keeps_its_public_fields(api_client, listener, musician, follow):
    follow(listener, musician)
    api_client.force_authenticate(listener)

    user = api_client.get(profile_url(musician)).data["user"]

    assert set(user) == {"id", "username", "display_name", "avatar_url", "role"}


def test_profile_uses_a_fixed_number_of_queries(api_client, listener, other_listener, follow):
    api_client.force_authenticate(other_listener)
    artists = [
        User.objects.create_user(
            username=f"solo{i:02}", email=f"solo{i}@example.com", role=User.Role.MUSICIAN
        )
        for i in range(10)
    ]
    follow(listener, artists[0])
    few = count_queries(lambda: api_client.get(profile_url(listener)))

    for artist in artists[1:]:
        follow(listener, artist)
        follow(other_listener, artist)
    many = count_queries(lambda: api_client.get(profile_url(listener)))

    assert many == few
