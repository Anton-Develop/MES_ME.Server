using MES_ME.Server.OpcUa;
using Microsoft.AspNetCore.SignalR;

namespace MES_ME.Server.Hubs;

/// <summary>
/// Клиент подписывается на группу тегов (или "all" или "controller:NAME").
/// Сервер присылает обновления при каждом изменении значения.
/// </summary>
public sealed class OpcUaHub : Hub
{
    private readonly IOpcUaService _opc;

    private readonly OpcUaOptions _options;

    public OpcUaHub(IOpcUaService opc, OpcUaOptions options)
    {
        _opc = opc;
        _options = options;
    }

    public Dictionary<string, bool> GetConnectionStates() =>
        _options.Controllers.ToDictionary(c => c.Name, c => _opc.IsControllerConnected(c.Name));

    // Клиент подключился — сразу отдаём все текущие значения
    public override async Task OnConnectedAsync()
    {
        await Clients.Caller.SendAsync("Snapshot", _opc.GetAllValues());
        await base.OnConnectedAsync();
    }

    // Клиент просит подписаться только на конкретные алиасы
    // Вызов: connection.invoke("Subscribe", ["f1_occup", "f1_sheet", "z1_1_te"])
    public async Task Subscribe(IEnumerable<string> aliases)
    {
        foreach (var alias in aliases)
            await Groups.AddToGroupAsync(Context.ConnectionId, $"tag:{alias}");
    }

    public async Task Unsubscribe(IEnumerable<string> aliases)
    {
        foreach (var alias in aliases)
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"tag:{alias}");
    }

    // Подписка на весь контроллер
    // Вызов: connection.invoke("SubscribeController", "PLC210")
    public async Task SubscribeController(string controllerName)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"controller:{controllerName}");
    }

    public async Task UnsubscribeController(string controllerName)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"controller:{controllerName}");
    }

    // Запрос снимка текущих значений — нужен компонентам,
    // которые монтируются ПОСЛЕ установки синглтон-соединения
    // Вызов: connection.invoke("GetSnapshot")
    public async Task GetSnapshot()
    {
        await Clients.Caller.SendAsync("Snapshot", _opc.GetAllValues());
    }

    // Получить snapshot конкретного контроллера
    // Вызов: connection.invoke("GetControllerSnapshot", "PLC210")
    public async Task GetControllerSnapshot(string controllerName)
    {
        var values = ((OpcUaService)_opc).GetControllerValues(controllerName);
        await Clients.Caller.SendAsync("ControllerSnapshot", controllerName, values);
    }

    // Запись значения в тег прямо из браузера
    // Вызов: connection.invoke("Write", "alias", 925)
    public async Task<bool> Write(string alias, object value)
    {
        return await _opc.WriteByAliasAsync(alias, value);
    }
}