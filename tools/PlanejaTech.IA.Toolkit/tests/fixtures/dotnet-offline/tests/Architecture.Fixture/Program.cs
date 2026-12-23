// Synthetic console architecture oracle: no NuGet dependencies.
var referencedAssemblies = typeof(Program).Assembly.GetReferencedAssemblies();
if (System.Array.Exists(referencedAssemblies, reference => reference.Name == "Fixture.Infrastructure"))
{
    System.Console.Error.WriteLine("Forbidden fixture dependency");
    return 1;
}
System.Console.WriteLine("PASS: fixture dependency check");
return 0;
