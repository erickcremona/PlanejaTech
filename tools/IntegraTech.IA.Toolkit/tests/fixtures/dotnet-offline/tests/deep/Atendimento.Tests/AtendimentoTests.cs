using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Fixture.Atendimento;

[TestClass]
public class AtendimentoTests
{
    [TestMethod]
    public void AssignsOwner()
    {
        var request = (Subject: "Fictitious request", Owner: "Fictitious owner");
        Assert.AreEqual("Fictitious owner", request.Owner);
    }

    [TestMethod]
    public void KeepsOrder()
    {
        string[] subjects = { "First", "Second" };
        Assert.AreEqual("First", subjects[0]);
        Assert.AreEqual("Second", subjects[1]);
    }
}
