"""
Song.genre (one free-text value) becomes Song.genres (several, picked from a
fixed Genre list, so names can't be misspelled).

Steps: create Genre, seed the default list, move every song's old genre over,
drop the old column. An old value with commas ("Rock, Turkish Pop") becomes
several genres. Each name is matched to a default ignoring case; a name not on
the list is kept as a new genre so no data is lost (admins can tidy those up).
"""
import django.db.models.functions.text
from django.db import migrations, models

# Grouped by family for easy editing; the API lists them alphabetically.
DEFAULT_GENRES = [
    # Rock
    "Rock",
    "Indie Rock",
    "Hard Rock",
    "Psychedelic Rock",
    "Progressive Rock",
    "Southern Rock",
    "Stoner Rock",
    "Anatolian Rock",
    "Grunge",
    "Britpop",
    "Shoegaze",
    "Dream Pop",
    "Gothic Rock",
    "New Wave",
    "Post-Punk",
    # Punk and hardcore
    "Punk",
    "Pop Punk",
    "Hardcore Punk",
    "Post-Hardcore",
    "Emo",
    # Metal
    "Metal",
    "Heavy Metal",
    "Thrash Metal",
    "Death Metal",
    "Black Metal",
    "Power Metal",
    "Progressive Metal",
    "Symphonic Metal",
    "Alternative Metal",
    "Nu Metal",
    "Metalcore",
    "Deathcore",
    "Djent",
    "Post-Metal",
    # Pop
    "Pop",
    "Indie Pop",
    "Synth-pop",
    "Electropop",
    "Hyperpop",
    "K-Pop",
    "J-Pop",
    "Turkish Pop",
    "Arabesque",
    # Hip-hop, R&B, soul
    "Hip-Hop",
    "Rap",
    "Trap",
    "Drill",
    "R&B",
    "Soul",
    "Funk",
    "Disco",
    # Electronic
    "Electronic",
    "Dance",
    "House",
    "Deep House",
    "Techno",
    "Ambient",
    "Downtempo",
    "Trip-Hop",
    "Synthwave",
    "Darkwave",
    "Lo-fi",
    # Folk, country, roots
    "Folk",
    "Country",
    "Alt-Country",
    "Americana",
    "Acoustic",
    # Jazz, blues, classical
    "Jazz",
    "Blues",
    "Classical",
    "Opera",
    # World
    "Latin",
    "Reggaeton",
    "Reggae",
    # Other
    "Alternative",
    "Indie",
    "Experimental",
    "Noise",
    "Instrumental",
    "Soundtrack",
]


def seed_and_copy(apps, schema_editor):
    Genre = apps.get_model("catalogue", "Genre")
    Song = apps.get_model("catalogue", "Song")
    by_lower = {}
    for name in DEFAULT_GENRES:
        genre = Genre.objects.create(name=name)
        by_lower[name.lower()] = genre
    for song in Song.objects.exclude(genre="").only("pk", "genre"):
        for part in song.genre.split(","):
            name = part.strip()
            if not name:
                continue
            genre = by_lower.get(name.lower())
            if genre is None:
                genre = by_lower[name.lower()] = Genre.objects.create(name=name)
            song.genres.add(genre)


def copy_back(apps, schema_editor):
    """Reverse: the genres joined with commas, the old one-field format."""
    Song = apps.get_model("catalogue", "Song")
    for song in Song.objects.prefetch_related("genres"):
        joined = ", ".join(sorted(g.name for g in song.genres.all()))[:50]
        if joined:
            Song.objects.filter(pk=song.pk).update(genre=joined)


class Migration(migrations.Migration):
    dependencies = [
        ("catalogue", "0003_alter_album_cover_alter_song_audio_file_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="Genre",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=50)),
            ],
            options={
                "ordering": ["name"],
                "constraints": [
                    models.UniqueConstraint(
                        django.db.models.functions.text.Lower("name"),
                        name="unique_genre_name_ignoring_case",
                    )
                ],
            },
        ),
        migrations.AddField(
            model_name="song",
            name="genres",
            field=models.ManyToManyField(blank=True, related_name="songs", to="catalogue.genre"),
        ),
        migrations.RunPython(seed_and_copy, copy_back),
        migrations.RemoveIndex(
            model_name="song",
            name="catalogue_s_genre_19dfd9_idx",
        ),
        migrations.RemoveField(
            model_name="song",
            name="genre",
        ),
    ]
