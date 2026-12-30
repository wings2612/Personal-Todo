using Microsoft.Data.Sqlite;
using System.Text.Json;

namespace WsTodo;

internal sealed class Store : IDisposable
{
    private readonly SqliteConnection db;

    internal Store(string path)
    {
        db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = path, Pooling = false
        }.ToString());
        db.Open();
        using var init = db.CreateCommand();
        init.CommandText = "CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)";
        init.ExecuteNonQuery();
    }

    private static string Key(string? key)
    {
        if (key is "workspace" or "wall" or "avatar" ||
            (key is { Length: 40 } && key.StartsWith("gallery-", StringComparison.Ordinal)
                && key[8..].All(Uri.IsHexDigit)))
            return key;
        throw new InvalidDataException();
    }

    public string Handle(JsonElement message)
    {
        using var cmd = db.CreateCommand();
        if (message.TryGetProperty("get", out var get))
        {
            cmd.CommandText = "SELECT v FROM kv WHERE k=$key";
            cmd.Parameters.AddWithValue("$key", Key(get.GetString()));
            return (string?)cmd.ExecuteScalar() ?? "";
        }

        using var transaction = db.BeginTransaction();
        cmd.Transaction = transaction;
        cmd.CommandText = "INSERT OR REPLACE INTO kv(k,v) VALUES($key,$value)";
        var key = cmd.Parameters.Add("$key", SqliteType.Text);
        var value = cmd.Parameters.Add("$value", SqliteType.Text);
        foreach (var item in message.GetProperty("put").EnumerateObject())
        {
            key.Value = Key(item.Name);
            value.Value = item.Value.GetString() ?? throw new InvalidDataException();
            cmd.ExecuteNonQuery();
        }
        if (message.TryGetProperty("keep", out var keep))
        {
            var retained = keep.EnumerateArray().Select(x => Key(x.GetString())).ToHashSet();
            var obsolete = new List<string>();
            cmd.Parameters.Clear();
            cmd.CommandText = "SELECT k FROM kv WHERE k GLOB 'gallery-*'";
            using (var rows = cmd.ExecuteReader())
                while (rows.Read())
                    if (!retained.Contains(rows.GetString(0))) obsolete.Add(rows.GetString(0));
            cmd.CommandText = "DELETE FROM kv WHERE k=$key";
            var remove = cmd.Parameters.Add("$key", SqliteType.Text);
            foreach (var name in obsolete)
            {
                remove.Value = name;
                cmd.ExecuteNonQuery();
            }
        }
        transaction.Commit();
        return "ok";
    }

    public void Dispose() => db.Dispose();
}
